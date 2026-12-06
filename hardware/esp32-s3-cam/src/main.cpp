#include <Arduino.h>
#include <Wire.h>
#include <WiFi.h>
#include <esp_camera.h>
#include <esp_http_server.h>

#include "camera_pins.h"
#ifdef RINGO_REVB_I2C_TOF
#include <VL53L1X.h>
#endif

namespace {
constexpr char kApName[] = "ESP32-RING-DEMO";
constexpr char kApPassword[] = "esp32cam";
#ifndef RINGO_REVB_I2C_TOF
constexpr int kTofRxPin = 1;  // TOF TXD -> ESP32 RX
constexpr int kTofTxPin = 2;  // TOF RXD -> ESP32 TX
#endif
constexpr int kHapticSdaPin = 21;
constexpr int kHapticSclPin = 14;
constexpr uint8_t kDrv2605Address = 0x5A;
constexpr uint32_t kTofPollIntervalMs = 200;
constexpr uint32_t kTofBaudRates[] = {115200, 38400, 9600};

#ifdef RINGO_REVB_I2C_TOF
VL53L1X tofSensor;
bool tofOnline = false;
#else
HardwareSerial tofSerial(1);
#endif
httpd_handle_t webServer = nullptr;
httpd_handle_t streamServer = nullptr;
volatile uint16_t latestDistanceMm = 0;
volatile uint32_t latestDistanceAtMs = 0;
uint32_t lastTofQueryAtMs = 0;
uint32_t lastTofLogAtMs = 0;
#ifndef RINGO_REVB_I2C_TOF
uint8_t tofFrame[7]{};
size_t tofFrameLength = 0;
size_t tofBaudIndex = 0;
uint32_t tofBaudChangedAtMs = 0;
uint32_t tofRxByteCount = 0;
bool tofBaudLocked = false;
bool useBroadcastAddress = false;
uint8_t tofConsecutiveFrames = 0;
#endif
bool hapticOnline = false;

const char kIndexHtml[] PROGMEM = R"HTML(
<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ESP32-S3-CAM</title><style>
body{margin:0;background:#111;color:#eee;font:16px system-ui;text-align:center}
main{max-width:900px;margin:auto;padding:18px}img{width:100%;height:auto;border-radius:12px;background:#222}
.pill{display:inline-block;padding:6px 12px;border-radius:999px;background:#173b2b;color:#74edae}
</style></head><body><main><h1>ESP32-S3-CAM</h1>
<p><span class="pill">摄像头在线</span> <span class="pill" id="tof">测距等待中</span></p>
<img src="http://192.168.4.1:81/stream" alt="摄像头实时画面">
<p>距离为传感器视场内目标的测量值，单位为毫米。</p>
<script>
async function refreshDistance(){
  try{
    const r=await fetch('/distance',{cache:'no-store'}),d=await r.json();
    document.getElementById('tof').textContent=d.valid?`距离 ${d.mm} mm`:'距离无效';
  }catch(e){document.getElementById('tof').textContent='测距离线'}
}
setInterval(refreshDistance,200);refreshDistance();
</script>
</main></body></html>)HTML";

esp_err_t indexHandler(httpd_req_t* req) {
  httpd_resp_set_type(req, "text/html; charset=utf-8");
  httpd_resp_set_hdr(req, "Cache-Control", "no-store");
  return httpd_resp_send(req, kIndexHtml, HTTPD_RESP_USE_STRLEN);
}

esp_err_t distanceHandler(httpd_req_t* req) {
  const uint16_t distance = latestDistanceMm;
  const uint32_t age = millis() - latestDistanceAtMs;
  const bool valid = latestDistanceAtMs != 0 && age < 1000 && distance != 0xFFFF;
  char json[96];
  snprintf(json, sizeof(json),
    "{\"valid\":%s,\"mm\":%u,\"age_ms\":%lu}",
    valid ? "true" : "false", static_cast<unsigned>(distance),
    static_cast<unsigned long>(age));
  httpd_resp_set_type(req, "application/json");
  httpd_resp_set_hdr(req, "Cache-Control", "no-store");
  return httpd_resp_sendstr(req, json);
}

bool drvWrite(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(kDrv2605Address);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

bool startHaptic() {
  Wire.begin(kHapticSdaPin, kHapticSclPin, 100000);
  Wire.beginTransmission(kDrv2605Address);
  if (Wire.endTransmission() != 0) return false;

  bool ok = true;
  ok &= drvWrite(0x01, 0x00);  // Internal trigger, leave standby.
  ok &= drvWrite(0x03, 0x01);  // ERM waveform library 1.
  ok &= drvWrite(0x1A, 0xB6);  // ERM feedback mode.
  ok &= drvWrite(0x1D, 0xA0);  // Closed-loop operation.
  return ok;
}

bool playHapticClick() {
  if (!hapticOnline) return false;
  bool ok = true;
  ok &= drvWrite(0x04, 1);     // Strong click, effect 1.
  ok &= drvWrite(0x05, 0);     // End waveform sequence.
  ok &= drvWrite(0x0C, 1);     // GO.
  if (!ok) hapticOnline = false;
  return ok;
}

bool playHapticPattern(const uint8_t* sequence, size_t length) {
  if (!hapticOnline || length == 0 || length > 8) return false;
  bool ok = drvWrite(0x0C, 0);  // Stop any previous sequence.
  for (size_t index = 0; index < 8; ++index) {
    ok &= drvWrite(static_cast<uint8_t>(0x04 + index),
                   index < length ? sequence[index] : 0);
  }
  ok &= drvWrite(0x0C, 1);
  if (!ok) hapticOnline = false;
  return ok;
}

esp_err_t hapticHandler(httpd_req_t* req) {
  char query[64]{};
  char command[16] = "click";
  if (httpd_req_get_url_query_len(req) > 0 &&
      httpd_req_get_url_query_str(req, query, sizeof(query)) == ESP_OK) {
    httpd_query_key_value(query, "cmd", command, sizeof(command));
  }

  bool ok = false;
  if (strcmp(command, "off") == 0) {
    ok = hapticOnline && drvWrite(0x0C, 0);
  } else if (strcmp(command, "left") == 0) {
    const uint8_t pattern[] = {1};                         // One click.
    ok = playHapticPattern(pattern, sizeof(pattern));
  } else if (strcmp(command, "right") == 0) {
    const uint8_t pattern[] = {1, 0x86, 1};                // Two clicks.
    ok = playHapticPattern(pattern, sizeof(pattern));
  } else if (strcmp(command, "up") == 0) {
    const uint8_t pattern[] = {47};                        // One buzz.
    ok = playHapticPattern(pattern, sizeof(pattern));
  } else if (strcmp(command, "down") == 0) {
    const uint8_t pattern[] = {47, 0x86, 47};              // Two buzzes.
    ok = playHapticPattern(pattern, sizeof(pattern));
  } else if (strcmp(command, "aligned") == 0) {
    const uint8_t pattern[] = {1, 0x84, 1, 0x84, 1};       // Confirmation.
    ok = playHapticPattern(pattern, sizeof(pattern));
  } else {
    ok = playHapticClick();
  }
  httpd_resp_set_type(req, "application/json");
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  char response[64];
  snprintf(response, sizeof(response), "{\"ok\":%s,\"cmd\":\"%s\"}",
           ok ? "true" : "false", command);
  return httpd_resp_sendstr(req, response);
}

esp_err_t streamHandler(httpd_req_t* req) {
  static const char* kType = "multipart/x-mixed-replace;boundary=frame";
  static const char* kBoundary = "\r\n--frame\r\n";
  char header[96];
  esp_err_t result = httpd_resp_set_type(req, kType);
  if (result != ESP_OK) return result;
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  httpd_resp_set_hdr(req, "Cache-Control", "no-store");

  while (true) {
    camera_fb_t* frame = esp_camera_fb_get();
    if (!frame) {
      Serial.println("Camera frame capture failed");
      return ESP_FAIL;
    }

    uint8_t* jpeg = frame->buf;
    size_t jpegLength = frame->len;
    uint8_t* converted = nullptr;
    if (frame->format != PIXFORMAT_JPEG) {
      if (!frame2jpg(frame, 80, &converted, &jpegLength)) {
        esp_camera_fb_return(frame);
        return ESP_FAIL;
      }
      jpeg = converted;
    }

    const int headerLength = snprintf(header, sizeof(header),
      "Content-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n",
      static_cast<unsigned>(jpegLength));
    result = httpd_resp_send_chunk(req, kBoundary, strlen(kBoundary));
    if (result == ESP_OK) result = httpd_resp_send_chunk(req, header, headerLength);
    if (result == ESP_OK) result = httpd_resp_send_chunk(req,
      reinterpret_cast<const char*>(jpeg), jpegLength);

    if (converted) free(converted);
    esp_camera_fb_return(frame);
    if (result != ESP_OK) break;
  }
  return result;
}

bool startCamera() {
  camera_config_t config{};
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = CAM_PIN_D0;
  config.pin_d1 = CAM_PIN_D1;
  config.pin_d2 = CAM_PIN_D2;
  config.pin_d3 = CAM_PIN_D3;
  config.pin_d4 = CAM_PIN_D4;
  config.pin_d5 = CAM_PIN_D5;
  config.pin_d6 = CAM_PIN_D6;
  config.pin_d7 = CAM_PIN_D7;
  config.pin_xclk = CAM_PIN_XCLK;
  config.pin_pclk = CAM_PIN_PCLK;
  config.pin_vsync = CAM_PIN_VSYNC;
  config.pin_href = CAM_PIN_HREF;
  config.pin_sccb_sda = CAM_PIN_SIOD;
  config.pin_sccb_scl = CAM_PIN_SIOC;
  config.pin_pwdn = CAM_PIN_PWDN;
  config.pin_reset = CAM_PIN_RESET;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  config.grab_mode = CAMERA_GRAB_LATEST;
  config.fb_location = CAMERA_FB_IN_PSRAM;
  config.jpeg_quality = 12;
  config.fb_count = 2;
  config.frame_size = FRAMESIZE_SVGA; // 800x600: enough detail for a face.

  if (!psramFound()) {
    Serial.println("PSRAM not found; using a smaller single frame buffer");
    config.fb_location = CAMERA_FB_IN_DRAM;
    config.fb_count = 1;
    config.frame_size = FRAMESIZE_QVGA;
  }

  const esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("Camera init failed: 0x%04x\n", err);
    return false;
  }

  sensor_t* sensor = esp_camera_sensor_get();
  if (sensor) {
    sensor->set_vflip(sensor, 0);
    sensor->set_hmirror(sensor, 0);
  }
  return true;
}

bool startWebServer() {
  httpd_config_t webConfig = HTTPD_DEFAULT_CONFIG();
  webConfig.max_uri_handlers = 4;
  webConfig.stack_size = 8192;
  if (httpd_start(&webServer, &webConfig) != ESP_OK) return false;

  httpd_uri_t indexUri{};
  indexUri.uri = "/";
  indexUri.method = HTTP_GET;
  indexUri.handler = indexHandler;
  httpd_register_uri_handler(webServer, &indexUri);

  httpd_uri_t distanceUri{};
  distanceUri.uri = "/distance";
  distanceUri.method = HTTP_GET;
  distanceUri.handler = distanceHandler;
  httpd_register_uri_handler(webServer, &distanceUri);

  httpd_uri_t hapticUri{};
  hapticUri.uri = "/haptic";
  hapticUri.method = HTTP_GET;
  hapticUri.handler = hapticHandler;
  httpd_register_uri_handler(webServer, &hapticUri);

  httpd_config_t streamConfig = HTTPD_DEFAULT_CONFIG();
  streamConfig.server_port = 81;
  streamConfig.ctrl_port = webConfig.ctrl_port + 1;
  streamConfig.max_uri_handlers = 2;
  streamConfig.stack_size = 8192;
  if (httpd_start(&streamServer, &streamConfig) != ESP_OK) return false;

  httpd_uri_t streamUri{};
  streamUri.uri = "/stream";
  streamUri.method = HTTP_GET;
  streamUri.handler = streamHandler;
  httpd_register_uri_handler(streamServer, &streamUri);
  return true;
}

#ifndef RINGO_REVB_I2C_TOF
uint16_t modbusCrc16(const uint8_t* data, size_t length) {
  uint16_t crc = 0xFFFF;
  while (length--) {
    crc ^= *data++;
    for (uint8_t bit = 0; bit < 8; ++bit) {
      crc = (crc & 1) ? static_cast<uint16_t>((crc >> 1) ^ 0xA001) : crc >> 1;
    }
  }
  return crc;
}

void acceptTofByte(uint8_t value) {
  ++tofRxByteCount;
  if (tofFrameLength == 0 && (value == 0 || value > 247)) return;
  tofFrame[tofFrameLength++] = value;

  if ((tofFrameLength == 2 && tofFrame[1] != 0x03) ||
      (tofFrameLength == 3 && tofFrame[2] != 0x02)) {
    tofFrameLength = 0;
    return;
  }
  if (tofFrameLength < sizeof(tofFrame)) return;

  const uint16_t receivedCrc = static_cast<uint16_t>(tofFrame[5]) |
                               (static_cast<uint16_t>(tofFrame[6]) << 8);
  if (receivedCrc == modbusCrc16(tofFrame, 5)) {
    latestDistanceMm = (static_cast<uint16_t>(tofFrame[3]) << 8) | tofFrame[4];
    latestDistanceAtMs = millis();
    if (tofConsecutiveFrames < 3) ++tofConsecutiveFrames;
    if (tofConsecutiveFrames >= 3) tofBaudLocked = true;
  } else {
    Serial.println("TOF CRC error");
  }
  tofFrameLength = 0;
}

void serviceTof() {
  while (tofSerial.available()) acceptTofByte(static_cast<uint8_t>(tofSerial.read()));

  const uint32_t now = millis();
  if (tofBaudLocked && now - latestDistanceAtMs >= 2000) {
    tofBaudLocked = false;
    tofConsecutiveFrames = 0;
    tofBaudChangedAtMs = now;
    Serial.println("TOF response lost; resuming baud scan");
  }
  if (now - lastTofQueryAtMs >= kTofPollIntervalMs) {
    uint8_t query[] = {0x01, 0x03, 0x00, 0x10, 0x00, 0x01, 0x00, 0x00};
    useBroadcastAddress = !useBroadcastAddress;
    query[0] = useBroadcastAddress ? 0x00 : 0x01;
    const uint16_t crc = modbusCrc16(query, 6);
    query[6] = static_cast<uint8_t>(crc);
    query[7] = static_cast<uint8_t>(crc >> 8);
    tofSerial.write(query, sizeof(query));
    lastTofQueryAtMs = now;
  }

  if (!tofBaudLocked && now - tofBaudChangedAtMs >= 2500) {
    tofBaudIndex = (tofBaudIndex + 1) % (sizeof(kTofBaudRates) / sizeof(kTofBaudRates[0]));
    tofSerial.end();
    delay(5);
    tofSerial.begin(kTofBaudRates[tofBaudIndex], SERIAL_8N1, kTofRxPin, kTofTxPin);
    tofFrameLength = 0;
    tofBaudChangedAtMs = now;
    Serial.printf("TOF probing baud: %lu (RX bytes seen: %lu)\n",
      static_cast<unsigned long>(kTofBaudRates[tofBaudIndex]),
      static_cast<unsigned long>(tofRxByteCount));
  }

  if (now - lastTofLogAtMs >= 1000) {
    if (now - latestDistanceAtMs < 1000 && latestDistanceMm != 0xFFFF) {
      Serial.printf("TOF distance: %u mm\n", static_cast<unsigned>(latestDistanceMm));
    } else {
      Serial.printf("TOF distance: invalid/offline (baud=%lu, RX bytes=%lu)\n",
        static_cast<unsigned long>(kTofBaudRates[tofBaudIndex]),
        static_cast<unsigned long>(tofRxByteCount));
    }
    lastTofLogAtMs = now;
  }
}
#else
void startTof() {
  tofSensor.setTimeout(100);
  tofOnline = tofSensor.init(true);  // Rev B I/O rail is 2.8 V.
  if (!tofOnline) {
    Serial.println("VL53L1X not found on shared I2C bus");
    return;
  }
  tofSensor.setDistanceMode(VL53L1X::Short);
  tofSensor.setMeasurementTimingBudget(50000);
  tofSensor.startContinuous(100);
  Serial.println("VL53L1X I2C ranging started");
}

void serviceTof() {
  if (!tofOnline || !tofSensor.dataReady()) return;
  const uint16_t value = tofSensor.read(false);
  if (!tofSensor.timeoutOccurred() &&
      tofSensor.ranging_data.range_status == VL53L1X::RangeValid &&
      value > 0 && value <= 600) {
    latestDistanceMm = value;
    latestDistanceAtMs = millis();
  }
}
#endif
}  // namespace

void setup() {
  Serial.begin(115200);
#ifndef RINGO_REVB_I2C_TOF
  tofSerial.begin(kTofBaudRates[tofBaudIndex], SERIAL_8N1, kTofRxPin, kTofTxPin);
  tofBaudChangedAtMs = millis();
#endif
  delay(1200);
  Serial.println("\nESP32-S3-CAM demo starting...");

  hapticOnline = startHaptic();
#ifdef RINGO_REVB_I2C_TOF
  startTof();
#endif
  Serial.printf("DRV2605L: %s (SDA=GPIO%d SCL=GPIO%d, address=0x%02X)\n",
    hapticOnline ? "online" : "not found", kHapticSdaPin, kHapticSclPin,
    kDrv2605Address);
  if (hapticOnline) {
    playHapticClick();
    delay(300);
  }

  if (!startCamera()) {
    Serial.println("Check include/camera_pins.h against your board schematic.");
    while (true) delay(1000);
  }

  WiFi.mode(WIFI_AP);
  WiFi.setSleep(false);
  if (!WiFi.softAP(kApName, kApPassword, 6, false, 4)) {
    Serial.println("Wi-Fi AP start failed");
    while (true) delay(1000);
  }

  if (!startWebServer()) {
    Serial.println("Web server start failed");
    while (true) delay(1000);
  }

  Serial.printf("Wi-Fi: %s  password: %s\n", kApName, kApPassword);
  Serial.printf("Open: http://%s/\n", WiFi.softAPIP().toString().c_str());
#ifdef RINGO_REVB_I2C_TOF
  Serial.println("TOF VL53L1X: shared I2C with DRV2605L");
#else
  Serial.printf("TOF UART1: RX=GPIO%d TX=GPIO%d, 115200 8N1\n", kTofRxPin, kTofTxPin);
#endif
}

void loop() {
  serviceTof();
  delay(2);
}

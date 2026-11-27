#include <Arduino.h>
#include <WebSocketsClient.h>
#include <driver/i2s.h>

#include "audio_config.h"
#include "audio_link.h"
#include "camera_pins.h"
#include "outlet_haptic.h"

namespace {
constexpr int kSampleRate = 16000;
constexpr size_t kMinMicSamples = 640;   // 40 ms, fits one TCP segment at steady state.
constexpr size_t kMaxMicSamples = 2048;  // Drain a backlog in fewer WebSocket writes.
WebSocketsClient socketClient;
int32_t microphoneBuffer[kMaxMicSamples];
int16_t pcmBuffer[kMaxMicSamples];
size_t micPending = 0;
bool wasListening = false;
bool audioReady = false;
bool connected = false;
bool playing = false;
bool guiding = false;
bool hapticClient = false;
bool pollPending = false;
uint32_t lastPoll = 0;
uint32_t lastAudioAtMs = 0;
uint32_t lastStatusAtMs = 0;

bool reservedPin(int pin) {
  const int reserved[] = {
    CAM_PIN_XCLK, CAM_PIN_SIOD, CAM_PIN_SIOC, CAM_PIN_D0, CAM_PIN_D1,
    CAM_PIN_D2, CAM_PIN_D3, CAM_PIN_D4, CAM_PIN_D5, CAM_PIN_D6,
    CAM_PIN_D7, CAM_PIN_VSYNC, CAM_PIN_HREF, CAM_PIN_PCLK,
    1, 2, 0, 3, 19, 20, 26, 27, 28, 29, 30, 31,
    32, 33, 34, 35, 36, 37, 43, 44, 45, 46
  };
  for (int used : reserved) {
    if (pin == used) return true;
  }
  return false;
}

bool pinsAvailable() {
  const int pins[] = {
    RINGO_MIC_BCLK, RINGO_MIC_WS, RINGO_MIC_DATA,
    RINGO_SPK_BCLK, RINGO_SPK_LRC, RINGO_SPK_DATA
  };
  for (size_t index = 0; index < 6; ++index) {
    if (pins[index] < 0 || pins[index] > 48 || reservedPin(pins[index])) {
      return false;
    }
    for (size_t other = 0; other < index; ++other) {
      if (pins[index] == pins[other]) return false;
    }
  }
  return true;
}

bool installMicrophone() {
  i2s_config_t config{};
  config.mode = static_cast<i2s_mode_t>(I2S_MODE_MASTER | I2S_MODE_RX);
  config.sample_rate = kSampleRate;
  config.bits_per_sample = I2S_BITS_PER_SAMPLE_32BIT;
  config.channel_format = I2S_CHANNEL_FMT_ONLY_LEFT;
  config.communication_format = I2S_COMM_FORMAT_STAND_I2S;
  config.intr_alloc_flags = ESP_INTR_FLAG_LEVEL1;
  // The Wi-Fi hotspot can stall a write for several hundred milliseconds.
  config.dma_buf_count = 16;
  config.dma_buf_len = 512;
  i2s_pin_config_t pins{};
  pins.bck_io_num = RINGO_MIC_BCLK;
  pins.ws_io_num = RINGO_MIC_WS;
  pins.data_out_num = I2S_PIN_NO_CHANGE;
  pins.data_in_num = RINGO_MIC_DATA;
  if (i2s_driver_install(I2S_NUM_0, &config, 0, nullptr) != ESP_OK) return false;
  if (i2s_set_pin(I2S_NUM_0, &pins) == ESP_OK) return true;
  i2s_driver_uninstall(I2S_NUM_0);
  return false;
}

bool installSpeaker() {
  i2s_config_t config{};
  config.mode = static_cast<i2s_mode_t>(I2S_MODE_MASTER | I2S_MODE_TX);
  config.sample_rate = kSampleRate;
  config.bits_per_sample = I2S_BITS_PER_SAMPLE_16BIT;
  config.channel_format = I2S_CHANNEL_FMT_ONLY_LEFT;
  config.communication_format = I2S_COMM_FORMAT_STAND_I2S;
  config.intr_alloc_flags = ESP_INTR_FLAG_LEVEL1;
  config.dma_buf_count = 8;
  config.dma_buf_len = 512;
  config.tx_desc_auto_clear = true;
  i2s_pin_config_t pins{};
  pins.bck_io_num = RINGO_SPK_BCLK;
  pins.ws_io_num = RINGO_SPK_LRC;
  pins.data_out_num = RINGO_SPK_DATA;
  pins.data_in_num = I2S_PIN_NO_CHANGE;
  if (i2s_driver_install(I2S_NUM_1, &config, 0, nullptr) != ESP_OK) return false;
  if (i2s_set_pin(I2S_NUM_1, &pins) == ESP_OK) return true;
  i2s_driver_uninstall(I2S_NUM_1);
  return false;
}

void socketEvent(WStype_t type, uint8_t* payload, size_t length) {
  if (type == WStype_CONNECTED) {
    connected = true;
    Serial.println("Audio: computer connected");
  } else if (type == WStype_DISCONNECTED) {
    hapticClient = pollPending = false;
    setOutletHaptic(false, 0);
    connected = false;
    playing = false;
    guiding = false;
    Serial.println("Audio: computer disconnected");
  } else if (type == WStype_TEXT) {
    String message(reinterpret_cast<char*>(payload), length);
    if (message == "haptic_hello") {
      hapticClient = true;
    } else if (message == "haptic_idle") {
      hapticClient = pollPending = false;
      setOutletHaptic(false, 0);
    } else if (hapticClient && pollPending && message.startsWith("haptic_set ")) {
      const String prefix = String("haptic_set ") + lastPoll + " ";
      if (millis() - lastPoll < 350 && message.startsWith(prefix)) {
        pollPending = false;
        const String command = message.substring(prefix.length());
        unsigned long captured;
        char tail;
        const uint32_t now = millis();
        if (sscanf(command.c_str(), "1 %lu%c", &captured, &tail) == 1
            && now - lastPoll < 350 && now - captured < 450) {
          const uint32_t lease = min(350UL - (now - lastPoll), 450UL - (now - captured));
          setOutletHaptic(true, now + lease);
        } else {
          setOutletHaptic(false, 0);
        }
      }
    } else if (message.indexOf("\"type\":\"audio_start\"") >= 0) {
      playing = true;
      lastAudioAtMs = millis();
    } else if (message.indexOf("\"type\":\"audio_end\"") >= 0) {
      lastAudioAtMs = millis();
    } else if (message.indexOf("\"type\":\"guidance_start\"") >= 0) {
      guiding = true;
    } else if (message.indexOf("\"type\":\"guidance_stop\"") >= 0) {
      guiding = false;
      lastAudioAtMs = millis();
    } else if (message.indexOf("\"type\":\"error\"") >= 0) {
      Serial.println("Audio: computer reported an error");
    }
  } else if (type == WStype_BIN && length >= 2) {
    playing = true;
    lastAudioAtMs = millis();
    size_t written = 0;
    const esp_err_t result = i2s_write(I2S_NUM_1, payload, length & ~size_t(1),
                                       &written, pdMS_TO_TICKS(200));
    if (result != ESP_OK || written != (length & ~size_t(1))) {
      Serial.println("Audio: speaker write failed");
    }
  }
}
}

void startAudioLink() {
  if (!RINGO_AUDIO_ENABLED) {
    Serial.println("Audio: disabled until microphone and amplifier are wired");
    return;
  }
  if (!pinsAvailable()) {
    Serial.println("Audio: disabled; GPIO assignment conflicts with board functions");
    return;
  }
  if (!installMicrophone()) {
    Serial.println("Audio: microphone I2S initialization failed");
    return;
  }
  if (!installSpeaker()) {
    i2s_driver_uninstall(I2S_NUM_0);
    Serial.println("Audio: speaker I2S initialization failed");
    return;
  }
  audioReady = true;
  socketClient.begin(RINGO_AUDIO_SERVER, RINGO_AUDIO_PORT, "/");
  socketClient.onEvent(socketEvent);
  socketClient.setReconnectInterval(5000);
  Serial.printf("Audio: connecting to %s:%u\n", RINGO_AUDIO_SERVER, RINGO_AUDIO_PORT);
}

void serviceAudioLink() {
  if (!audioReady) return;
  socketClient.loop();
  if (connected && hapticClient && millis() - lastPoll >= 120) {
    lastPoll = millis();
    // Report an unavailable driver once. Its state cannot recover until reboot.
    hapticClient = outletHapticAvailable();
    pollPending = hapticClient;
    String poll = String("haptic_poll ") + lastPoll + " " +
        int(hapticClient) + " " + int(outletHapticRunning());
    socketClient.sendTXT(poll);
  }
  if (playing && millis() - lastAudioAtMs > 400) playing = false;
  if (!connected || playing || guiding) {
    micPending = 0;
    wasListening = false;
    return;
  }

  size_t bytesRead = 0;
  if (!wasListening) {
    // Discard audio captured during speech playback or disconnection.
    do {
      if (i2s_read(I2S_NUM_0, microphoneBuffer, sizeof(microphoneBuffer),
                   &bytesRead, 0) != ESP_OK) break;
    } while (bytesRead == sizeof(microphoneBuffer));
    wasListening = true;
  }
  const size_t remaining = (kMaxMicSamples - micPending) * sizeof(int32_t);
  if (i2s_read(I2S_NUM_0, microphoneBuffer + micPending, remaining, &bytesRead, 0) == ESP_OK)
    micPending += bytesRead / sizeof(int32_t);
  if (micPending >= kMinMicSamples) {
    for (size_t index = 0; index < micPending; ++index) {
      pcmBuffer[index] = static_cast<int16_t>(microphoneBuffer[index] >> 14);
    }
    socketClient.sendBIN(reinterpret_cast<uint8_t*>(pcmBuffer),
                         micPending * sizeof(int16_t));
    micPending = 0;
  }
  if (millis() - lastStatusAtMs >= 5000) {
    Serial.printf("Audio: connected, playing=%s\n", playing ? "yes" : "no");
    lastStatusAtMs = millis();
  }
}

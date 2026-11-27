#include "outlet_haptic.h"

#include <Wire.h>
#include <atomic>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <freertos/task.h>

namespace {
// ESP32-S3 qio_opi camera uses I2C1. Use the opposite hardware controller.
#if CONFIG_SCCB_HARDWARE_I2C_PORT1
TwoWire& bus = Wire;
#else
TwoWire& bus = Wire1;
#endif
constexpr int kSda = 21, kScl = 14, kEnable = 48;
constexpr uint8_t kDrv = 0x5a;
static_assert(RINGO_ERM_CLAMP >= 0 && RINGO_ERM_CLAMP <= 255, "Check OD_CLAMP");
static_assert(RINGO_ERM_RTP >= 0 && RINGO_ERM_RTP <= 127, "Use signed positive RTP");
static_assert(RINGO_ERM_MAX_MS >= 0 && RINGO_ERM_MAX_MS < 0x7fffffff, "Check maximum duration");

struct Lease {
  bool on;
  uint32_t expires;
};
QueueHandle_t updates = nullptr;
std::atomic<bool> available{false}, running{false};

bool writeReg(uint8_t reg, uint8_t value) {
  bus.beginTransmission(kDrv);
  bus.write(reg);
  bus.write(value);
  return bus.endTransmission() == 0;
}

void disableDriver() {
  digitalWrite(kEnable, LOW);
  running = false;
  available = false;
}

void motorTask(void*) {
  uint32_t started = 0;
  Lease current{false, 0};
  while (available) {
    Lease next{};
    if (xQueueReceive(updates, &next, pdMS_TO_TICKS(10)) == pdTRUE) current = next;
    const uint32_t now = millis();
    if (running && now - started >= RINGO_ERM_MAX_MS) {
      disableDriver();  // Latched until the operator checks the motor and resets the device.
      Serial.println("Haptic: maximum run reached; driver disabled");
      break;
    }
    const bool on = current.on && static_cast<int32_t>(current.expires - now) > 0;
    if (on == running) continue;
    if (!writeReg(0x02, on ? RINGO_ERM_RTP : 0)) {
      disableDriver();  // EN cuts the output even if the I2C stop write fails.
      Serial.println("Haptic: I2C fault; driver disabled");
      break;
    }
    running = on;
    if (on) started = now;
  }
  vTaskDelete(nullptr);
}
}

void startOutletHaptic() {
  if (!RINGO_ERM_CLAMP || !RINGO_ERM_RTP || !RINGO_ERM_MAX_MS) {
    Serial.println("Haptic: disabled until ERM parameters are set");
    return;
  }
  pinMode(kEnable, OUTPUT);
  digitalWrite(kEnable, LOW);
  delay(2);
  if (!bus.begin(kSda, kScl, 100000)) return;
  bus.setTimeOut(15);
  digitalWrite(kEnable, HIGH);
  delay(2);
  // ERM, signed RTP, open loop, no automatic startup boost.
  if (!writeReg(0x01, 0x00) || !writeReg(0x02, 0) || !writeReg(0x1a, 0x36)
      || !writeReg(0x1b, 0x13) || !writeReg(0x1d, 0x20)
      || !writeReg(0x17, RINGO_ERM_CLAMP) || !writeReg(0x01, 0x05)) {
    disableDriver();
    return;
  }
  updates = xQueueCreate(1, sizeof(Lease));
  available = updates != nullptr;
  if (!available || xTaskCreate(motorTask, "outlet_motor", 3072, nullptr, 3, nullptr) != pdPASS) {
    disableDriver();
    return;
  }
  Serial.println("Haptic: ERM driver ready");
}

void setOutletHaptic(bool enabled, uint32_t expires) {
  if (!available) return;
  Lease lease{enabled, expires};
  xQueueOverwrite(updates, &lease);
}
bool outletHapticAvailable() { return available; }
bool outletHapticRunning() { return running; }

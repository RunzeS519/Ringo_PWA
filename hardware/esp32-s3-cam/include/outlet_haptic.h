#pragma once
#include <Arduino.h>

// Set all three from the actual ERM motor and the bench test before enabling.
#if __has_include("outlet_motor.local.h")
#include "outlet_motor.local.h"
#endif
#ifndef RINGO_ERM_CLAMP
#define RINGO_ERM_CLAMP 0
#endif
#ifndef RINGO_ERM_RTP
#define RINGO_ERM_RTP 0
#endif
#ifndef RINGO_ERM_MAX_MS
#define RINGO_ERM_MAX_MS 0
#endif

void startOutletHaptic();
void setOutletHaptic(bool enabled, uint32_t expires);
bool outletHapticAvailable();
bool outletHapticRunning();

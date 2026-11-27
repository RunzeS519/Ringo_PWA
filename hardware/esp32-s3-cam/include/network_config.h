#pragma once

#if __has_include("wifi_secrets.h")
#include "wifi_secrets.h"
#endif

#ifndef RINGO_WIFI_SSID
#define RINGO_WIFI_SSID ""
#endif

#ifndef RINGO_WIFI_PASSWORD
#define RINGO_WIFI_PASSWORD ""
#endif

#ifndef RINGO_AUDIO_SERVER
#define RINGO_AUDIO_SERVER "192.168.4.2"
#endif

#ifndef RINGO_USE_SAVED_WIFI
#define RINGO_USE_SAVED_WIFI 0
#endif

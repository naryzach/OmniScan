#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APK_PATH="${SCRIPT_DIR}/android/app/build/outputs/apk/debug/app-debug.apk"
DEVICE_IP="${OMNISCAN_DEVICE_IP:?Set OMNISCAN_DEVICE_IP to the phone address shown under Wireless debugging}"
PORT="${1:-46269}"
PAIR_CODE="$2"

if [ ! -f "$APK_PATH" ]; then
    echo "❌ APK not found at $APK_PATH"
    exit 1
fi

echo "📱 Target Android Device: $DEVICE_IP:$PORT"

if [ -n "$PAIR_CODE" ]; then
    echo "🔑 Pairing with code $PAIR_CODE on port $PORT..."
    adb pair "$DEVICE_IP:$PORT" "$PAIR_CODE"
fi

echo "🔌 Connecting via ADB..."
adb connect "$DEVICE_IP:$PORT"

echo "📋 Checking connected devices..."
adb devices

echo "🚀 Installing OmniScan..."
adb -s "$DEVICE_IP:$PORT" install -r "$APK_PATH"

echo "🎉 Installation complete! Launching app..."
adb -s "$DEVICE_IP:$PORT" shell am start -n com.omniscan.obdpro/.MainActivity
echo "✅ Done!"

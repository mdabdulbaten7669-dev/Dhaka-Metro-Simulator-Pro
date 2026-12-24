#!/usr/bin/env bash
set -euo pipefail

echo "Building web bundle..."
npm run build

echo "Syncing Capacitor Android project..."
if [ ! -d "android" ]; then
  npx cap add android
else
  npx cap sync android
fi

node scripts/patch-android-manifest.mjs

npx cap sync android

echo "Compiling Debug APK with Gradle..."
(cd android && chmod +x gradlew && ./gradlew assembleDebug --no-daemon)

mkdir -p apk-output
cp android/app/build/outputs/apk/debug/app-debug.apk apk-output/Dhaka-Metro-Simulator-Pro.apk
echo "Done! APK saved to apk-output/Dhaka-Metro-Simulator-Pro.apk"

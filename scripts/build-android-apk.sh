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

node <<'EOF'
const fs = require('fs');
const p = 'android/app/src/main/AndroidManifest.xml';
let xml = fs.readFileSync(p, 'utf8');
if (!xml.includes('android:screenOrientation=')) {
  xml = xml.replace(
    /<activity([^>]*?)android:name="[^"]*MainActivity"/,
    '<activity$1android:name=".MainActivity" android:screenOrientation="sensorLandscape"'
  );
  if (!xml.includes('android:screenOrientation=')) {
    xml = xml.replace(/<activity\b/, '<activity android:screenOrientation="sensorLandscape"');
  }
} else {
  xml = xml.replace(/android:screenOrientation="[^"]*"/g, 'android:screenOrientation="sensorLandscape"');
}
fs.writeFileSync(p, xml, 'utf8');
console.log('Updated AndroidManifest.xml for sensorLandscape');
EOF

npx cap sync android

echo "Compiling Debug APK with Gradle..."
(cd android && chmod +x gradlew && ./gradlew assembleDebug --no-daemon)

mkdir -p apk-output
cp android/app/build/outputs/apk/debug/app-debug.apk apk-output/Dhaka-Metro-Simulator-Pro.apk
echo "Done! APK saved to apk-output/Dhaka-Metro-Simulator-Pro.apk"

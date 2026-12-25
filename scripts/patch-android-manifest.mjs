import fs from 'node:fs';
import path from 'node:path';

const manifestPath = 'android/app/src/main/AndroidManifest.xml';

if (!fs.existsSync(manifestPath)) {
  console.error(`AndroidManifest.xml not found at ${manifestPath}`);
  process.exit(1);
}

let xml = fs.readFileSync(manifestPath, 'utf8');

if (!xml.includes('android:screenOrientation=')) {
  xml = xml.replace(
    /<activity([^>]*?)android:name="[^"]*MainActivity"/,
    '<activity$1android:name=".MainActivity" android:screenOrientation="sensorLandscape"'
  );
  if (!xml.includes('android:screenOrientation=')) {
    xml = xml.replace(/<activity\b/, '<activity android:screenOrientation="sensorLandscape"');
  }
} else {
  xml = xml.replace(
    /android:screenOrientation="[^"]*"/g,
    'android:screenOrientation="sensorLandscape"'
  );
}

if (!xml.includes('android:resizeableActivity=')) {
  xml = xml.replace(/<activity\b/, '<activity android:resizeableActivity="true"');
} else {
  xml = xml.replace(/android:resizeableActivity="[^"]*"/g, 'android:resizeableActivity="true"');
}

const fullConfigChanges =
  'orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode|navigation|density';
if (xml.includes('android:configChanges=')) {
  xml = xml.replace(
    /android:configChanges="[^"]*"/g,
    `android:configChanges="${fullConfigChanges}"`
  );
} else {
  xml = xml.replace(/<activity\b/, `<activity android:configChanges="${fullConfigChanges}"`);
}

if (!xml.includes('android:exported=')) {
  xml = xml.replace(/<activity\b/, '<activity android:exported="true"');
}

// Required on Android 11+ (API 30+) so native TextToSpeech can bind to Google/Samsung TTS engines
if (!xml.includes('android.intent.action.TTS_SERVICE')) {
  const ttsQuery = `    <queries>\n        <intent>\n            <action android:name="android.intent.action.TTS_SERVICE" />\n        </intent>\n    </queries>\n`;
  xml = xml.replace(/<\/manifest>/, `${ttsQuery}</manifest>`);
}

fs.writeFileSync(manifestPath, xml, 'utf8');

// Edge-to-edge notch/cutout support on Android 9+ (API 28+)
const valuesV28Dir = 'android/app/src/main/res/values-v28';
if (fs.existsSync('android/app/src/main/res')) {
  fs.mkdirSync(valuesV28Dir, { recursive: true });
  const cutoutStyles = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>
    </style>
    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>
        <item name="android:windowFullscreen">true</item>
    </style>
</resources>
`;
  fs.writeFileSync(path.join(valuesV28Dir, 'styles.xml'), cutoutStyles, 'utf8');
}

console.log('Updated AndroidManifest.xml (sensorLandscape, resizeableActivity, configChanges, TTS_SERVICE) and cutout styles.');

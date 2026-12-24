import fs from 'node:fs';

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

if (!xml.includes('android:exported=')) {
  xml = xml.replace(/<activity\b/, '<activity android:exported="true"');
}

// Required on Android 11+ (API 30+) so native TextToSpeech can bind to Google/Samsung TTS engines
if (!xml.includes('android.intent.action.TTS_SERVICE')) {
  const ttsQuery = `    <queries>\n        <intent>\n            <action android:name="android.intent.action.TTS_SERVICE" />\n        </intent>\n    </queries>\n`;
  xml = xml.replace(/<\/manifest>/, `${ttsQuery}</manifest>`);
}

fs.writeFileSync(manifestPath, xml, 'utf8');
console.log('Updated AndroidManifest.xml with sensorLandscape and TTS_SERVICE query.');

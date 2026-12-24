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

fs.writeFileSync(manifestPath, xml, 'utf8');
console.log('Successfully updated AndroidManifest.xml with sensorLandscape orientation.');

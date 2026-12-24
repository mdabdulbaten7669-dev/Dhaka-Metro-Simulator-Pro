# Dhaka Metro Simulator Pro — Android APK Output Folder

This folder is the target directory for the compiled Android APK:
`apk-output/Dhaka-Metro-Simulator-Pro.apk`

## Why no `.apk` binary is pre-compiled here
This cloud web preview environment does not include **Java JDK 17**, **Gradle**, or the **Android SDK** (`sdkmanager`), so an actual signed/debug Android `.apk` binary cannot be compiled inside this sandbox.

## How to generate the real `.apk` automatically (Recommended: GitHub Actions)
1. Push this project to a GitHub repository on the `main` branch.
2. Open the **Actions** tab on GitHub — the pre-configured workflow `.github/workflows/build-apk.yml` automatically runs:
   - Node.js 20 + Java 17 (Temurin) + Android SDK setup
   - `npm install --legacy-peer-deps`
   - `npm run build`
   - `npx cap add android` / `npx cap sync android`
   - Sets `android:screenOrientation="sensorLandscape"` in `AndroidManifest.xml`
   - Compiles `android/app/build/outputs/apk/debug/app-debug.apk`
   - Copies it to `apk-output/Dhaka-Metro-Simulator-Pro.apk` and uploads it as artifact **`Dhaka-Metro-Simulator-Pro-APK`**
3. Download **`Dhaka-Metro-Simulator-Pro-APK`** from the completed workflow run and install the `.apk` on your Android device.

## Or build locally on Windows / macOS / Linux
With Node.js 20, Java 17, and Android Studio/SDK installed, run:
```bash
bash scripts/build-android-apk.sh
```
The compiled file will be placed right here at:
`apk-output/Dhaka-Metro-Simulator-Pro.apk`

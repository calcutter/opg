# Run OPG as an app

Build the game and install the wrapper dependencies from the game directory. Use Node.js 22.12 or newer.

```sh
npm ci
npm run build
npm --prefix native ci
```

Rebuild after editing the game. The native apps include the built web assets and can play offline.

## macOS, Windows, and Linux

Launch a desktop development window, or package the game for the current desktop.

```sh
npm --prefix native run desktop
npm --prefix native run package:desktop
```

Find the resulting app in `native/release/`. The macOS package receives a local ad hoc signature. To specify a platform and architecture, append them after `--`.

```sh
npm --prefix native run package:desktop -- darwin arm64
npm --prefix native run package:desktop -- win32 x64
npm --prefix native run package:desktop -- linux x64
```

Open `OPG.app` on macOS or launch `OPG.exe` on Windows. Run `./OPG` from the Linux package directory. Keep the files in each package together when moving it.

## iOS

With Xcode 27 and a booted iOS Simulator, build, install, and launch OPG with one command.

```sh
npm --prefix native run ios
```

Append `-- <simulator UUID>` to choose a specific booted simulator. For a physical device, sync the web build and open `native/ios/App/App.xcodeproj` in Xcode. Select a development signing team and your connected device before running the App scheme.

```sh
npm --prefix native run sync:mobile -- ios
```

## Android

Install JDK 21, Android SDK Platform 36, and Android SDK Build-Tools 35.0.0. Set `JAVA_HOME` and `ANDROID_HOME` or open the project with Android Studio. Sync the web build and build a debug APK.

```sh
npm --prefix native run sync:mobile -- android
cd native/android
./gradlew assembleDebug
```

On Windows, use `gradlew.bat assembleDebug`. With an Android emulator or connected device, install `native/android/app/build/outputs/apk/debug/app-debug.apk` with `adb install -r` or run the app from Android Studio.

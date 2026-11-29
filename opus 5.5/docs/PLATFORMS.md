# OPG — platform builds

The game is a Vite + Phaser 4 web app (`npm run build` → `dist/`, `base: './'`). Every native target wraps that same
`dist/`. **All packaging scripts rebuild `dist/` first.**

| Target | Shell | Command | Output |
| --- | --- | --- | --- |
| Web | — | `npm run build` | `dist/` |
| macOS | Electron | `npm run dist:mac` | `release/OPG-<ver>-mac-universal.dmg` + `.zip` (universal arm64+x64, ad-hoc signed), `release/mac-universal/OPG.app` |
| Windows | Electron | `npm run dist:win` | `release/OPG-<ver>-win-x64.exe` (NSIS installer) + `release/OPG-<ver>-win-x64.zip` (portable), `release/win-unpacked/` |
| Linux | Electron | `npm run dist:linux` | `release/OPG-<ver>-linux-x86_64.AppImage` + `release/OPG-<ver>-linux-x64.tar.gz`, `release/linux-unpacked/` |
| All desktop | Electron | `npm run dist:all` | all of the above |
| iOS | Capacitor 8 | `npm run ios:sim` / `npx cap open ios` | `ios/build/Build/Products/Debug-iphonesimulator/App.app` |
| Android | Capacitor 8 | `npm run android:build` | `android/app/build/outputs/apk/debug/app-debug.apk` |

`release/`, `ios/build/`, `android/**/build/`, `android/.gradle/` and `android/local.properties` are gitignored.

## Prerequisites

- Node 20+ (tested with 24), `npm install`.
- Desktop: nothing else. The first electron-builder run downloads Electron, the NSIS bundle and the AppImage tools
  into `~/Library/Caches/electron-builder`. All three desktop targets build on an Apple-Silicon Mac. We use the
  `toolsets` `nsis: 1.2.1` and `appimage: 1.0.3` because the legacy toolsets ship x86_64-only binaries, which fail with
  `spawn Unknown system error -86` when Rosetta isn't installed.
- iOS: Xcode 16+ (tested with Xcode 27), an iOS Simulator runtime. Dependencies come from Swift Package Manager, so
  CocoaPods isn't needed. To build for a device, set your team in Xcode (`npx cap open ios`) → Signing & Capabilities.
- Android: Android SDK with **platform `android-36`** and build-tools 36, plus a **JDK 17–24**. Gradle 8.14 can't run
  on JDK 25, which is the version Android Studio's current bundled JBR ships. `scripts/android.mjs` picks a suitable
  JDK automatically (`$JAVA_HOME` → Android Studio JBR → `/usr/libexec/java_home -V`) and writes
  `android/local.properties` from `$ANDROID_HOME` or `~/Library/Android/sdk`.

## Desktop (Electron)

Files: `electron/main.cjs` (main process), `electron/preload.cjs` (preload), `scripts/electron-dev.mjs`, electron-builder
config in `package.json` → `"build"`, icons in `build/`.

- The window is 1440×900 by default, with a minimum of 960×600, background `#05060a` and title `OPG`. Context
  isolation and the sandbox are on; node integration is off. There is no menu bar on Windows or Linux. On macOS there is
  an app menu (About/Hide/Quit) and View → Toggle Full Screen (^⌘F). On Windows and Linux, F11 or Alt+Enter toggles
  fullscreen.
- The game is served from a privileged custom scheme, **`app://opg/`** (`protocol.handle`), not from `file://`. That
  way ES-module scripts, `fetch`/XHR audio loading + `decodeAudioData`, and `localStorage` behave exactly as on the
  web. All of these were checked in the packaged app. Autoplay is allowed without a gesture
  (`autoplay-policy=no-user-gesture-required`).
- `window.opgNative` (preload):
  - `platform`: `'darwin' | 'win32' | 'linux'`
  - `setFullscreen(on) → Promise<boolean>`
  - `isFullscreen() → Promise<boolean>`
  - `quit()`
  - `onFullscreenChange(cb) → unsubscribe`: fires when the user toggles fullscreen via F11 or the macOS green button.
- Commands:
  - `npm run electron:dev` starts Vite on port 8095 (`OPG_DEV_PORT`) and Electron with `VITE_DEV_SERVER_URL`. Use
    Ctrl/Cmd+Shift+I for devtools.
  - `npm run electron` builds, then runs the production `dist/` in Electron.
  - `npm run electron:smoke` is a headless-ish smoke test. It prints every renderer console message, captures the page
    to `shots/platform/electron-smoke.png` after 8 s, and exits 1 on any renderer error.
- Flags (also work on the packaged binary, e.g. `release/mac-universal/OPG.app/Contents/MacOS/OPG --smoke=6`):
  - `--smoke[=sec]`
  - `--smoke-out=file.png`
  - `--smoke-eval="js"`: runs about 1.5 s before the capture and prints the result.
- Signing: macOS builds are **ad-hoc signed** (`mac.identity: "-"`), not notarized. Users who download the dmg/zip
  must right-click → Open the first time, or run `xattr -dr com.apple.quarantine OPG.app`. For real distribution, set
  `mac.identity` to a Developer ID and add notarization. Windows builds are unsigned, so SmartScreen will warn.
- Windows installer: NSIS assisted installer (lets the user pick the directory, x64), plus a portable zip.

## iOS (Capacitor)

Config: `capacitor.config.json` (`appId com.opg.opus55`, `appName OPG`, `webDir dist`, built-in `SystemBars` plugin
`hidden: true`). Native project: `ios/App` (SPM).

What was customized:
- `Info.plist`:
  - landscape only (`UISupportedInterfaceOrientations` and `~ipad` = LandscapeRight/LandscapeLeft)
  - `UIRequiresFullScreen`
  - `UIStatusBarHidden` + `UIViewControllerBasedStatusBarAppearance = false`
  - `UIUserInterfaceStyle = Dark`
  - `UIRequiredDeviceCapabilities = arm64`
  - `ITSAppUsesNonExemptEncryption = false`
- `AppDelegate.swift` → `GameViewController` (a subclass of `CAPBridgeViewController`, wired in `Main.storyboard`):
  - hides the status bar
  - restricts orientation to landscape
  - defers system edge gestures
  - disables WebView bounce, scroll, pinch-zoom, link previews and back/forward swipes; no content insets
  - sets a dark background
  - The home indicator auto-hides through Capacitor's SystemBars plugin. Inline media playback and
    no-gesture media are Capacitor defaults.
- `LaunchScreen.storyboard`: a dark background with the centered icon (`Splash.imageset`). The app icon is a single
  1024² `AppIcon.appiconset`.

Commands:
- `npm run cap:sync`: build + `npx cap sync` (copies `dist/` into both native projects).
- `npm run ios:build:sim`: sync + `xcodebuild` (Debug, generic iOS Simulator, `-derivedDataPath ios/build`,
  no signing).
- `npm run ios:sim`: sync, build, boot a simulator if none is booted (prefers the newest "iPhone … Pro"), install,
  launch.
  - Options: `node scripts/ios.mjs run --device "iPhone 17 Pro" --console` (or `OPG_SIM=<name|udid>`).
  - `--console` streams the app's stdout. Capacitor echoes JS `console.*` there as `⚡️ [log] - …`.
- Screenshot: `xcrun simctl io booted screenshot shot.png`.
- Device / App Store: `npx cap open ios`, set the signing team, then Product → Archive.

## Android (Capacitor)

Native project: `android/`.

What was customized:
- `AndroidManifest.xml`: `screenOrientation="sensorLandscape"`, `resizeableActivity="false"`, GLES 2 required.
- `MainActivity.java`:
  - immersive fullscreen: system bars hidden, transient on swipe, re-applied on focus/resume
  - keeps the screen on
  - draws into the display cutout
  - dark WebView, no overscroll
- `styles.xml` / `opg_colors.xml`: a dark window background.
- Launcher icons (legacy, round and adaptive foreground on `#05060A`) and splash drawables are generated.

Commands:
- `npm run android:build`: sync + `gradlew assembleDebug` → `android/app/build/outputs/apk/debug/app-debug.apk`.
- `npm run android:run`: also runs `adb install -r` and launches on the connected device or emulator.
- `node scripts/android.mjs build --release` builds an unsigned release APK. Sign it with your keystore, or use
  Android Studio (`npm run android:open`).

## Icons

`npm run icons` (`scripts/gen-icons.mjs`, no dependencies) procedurally draws the icon: a moon over pine silhouettes
with "OPG". It writes:
- `build/icon.png` (1024, macOS-style rounded square with margin)
- `build/icon-square.png` (full-bleed, opaque)
- `build/icon.icns` (via `iconutil`)
- `build/icon.ico` (16–256)
- `build/icons/*.png` (Linux)
- the iOS AppIcon and splash, and the Android mipmaps and splashes, when `ios/` and `android/` exist

Re-run it after `npx cap add …` regenerates a native project.

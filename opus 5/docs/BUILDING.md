# Building OPG

OPG ships to **Windows, macOS, Linux, iOS and Android**. All five are the same
thing: a web view around the Vite build in `dist/`. There is **no Capacitor and
no Cordova**, and nothing here needs CocoaPods, Ruby or a package manager beyond
npm — a bare checkout with Node (and Xcode for iOS, the Android SDK for Android)
is enough.

```
dist/                                   <- the one web build, produced by Vite
platforms/electron/                     <- Windows, macOS, Linux
platforms/ios/                          <- hand-written Xcode project (WKWebView)
platforms/android/                      <- hand-written Gradle project (WebView)
tools/sync-native.mjs                   <- copies dist/ into the two mobile shells
tools/gen_icons.py                      <- draws every app icon from the game palette
```

---

## 0. Prerequisites

| Target | Needs |
|---|---|
| Web / all | Node 20+, `npm install` |
| Windows / macOS / Linux | nothing more (electron + electron-builder are devDependencies) |
| iOS | macOS with Xcode 15+ (command line tools selected). **No Apple account needed** for the Simulator. |
| Android | Android SDK (platform 35, build-tools) + JDK 17, normally via Android Studio |
| Icons (optional) | Python 3 with Pillow — only if you want to regenerate the icons |

First build of anything:

```bash
npm install
npm run build          # typecheck + vite build  ->  dist/
```

`npm run build:fast` skips the typecheck. Every platform script below runs the
web build for you, so you rarely need to run it by hand.

---

## 1. Desktop — Windows, macOS, Linux (Electron)

```bash
npm run electron       # build the web bundle, then run the desktop shell
```

For live reload, run Vite and the shell side by side in two terminals:

```bash
npm run dev            # terminal 1 — http://127.0.0.1:5273
npm run electron:dev   # terminal 2 — attaches via OPG_DEV_URL
```

`OPG_DEV_URL` is read by `platforms/electron/main.cjs`; unset, it loads
`dist/index.html` off disk.

### Installers

```bash
npm run dist:mac       # dmg + zip, arm64 and x64
npm run dist:win       # nsis installer + portable exe, x64
npm run dist:linux     # AppImage + deb, x64
```

Output lands in `release/`. Configuration is `platforms/electron/builder.json`.
Cross-building Windows installers from macOS/Linux needs Wine; building the
macOS targets requires macOS. The macOS config sets `"identity": null`, so the
artifacts are **unsigned and un-notarised** — fine for local use, not for
distribution. Set a real identity (and `hardenedRuntime` entitlements) before
you ship.

### What the shell gives the game

`platforms/electron/preload.cjs` exposes exactly the bridge that
`src/core/Platform.ts` looks for, over `contextBridge` with
`contextIsolation: true` and `nodeIntegration: false`:

```js
window.OPG_NATIVE = { electron: true, setFullscreen(on), isFullscreen(), quit() }
```

`setFullscreen` drives the real `BrowserWindow`, and the main process pushes a
message back whenever fullscreen changes by another route (F11, the green
button, Esc) so the in-game Settings toggle never goes stale. The window is
1440x900 (minimum 1024x640), remembers its size, position, maximised and
fullscreen state between runs, and refuses to navigate anywhere outside the
bundle — real links open in the user's browser.

---

## 2. iOS

```bash
npm run ios:sync       # build the web bundle and copy it to platforms/ios/www
npm run ios:open       # open the project in Xcode, then just press Run
```

Or entirely from the command line, against an already-booted simulator:

```bash
npm run ios:run
```

which is the long way round of:

```bash
node tools/sync-native.mjs ios
xcodebuild -project platforms/ios/OPG.xcodeproj -scheme OPG \
  -sdk iphonesimulator -configuration Debug \
  -derivedDataPath platforms/ios/build build CODE_SIGNING_ALLOWED=NO
xcrun simctl install booted platforms/ios/build/Build/Products/Debug-iphonesimulator/OPG.app
xcrun simctl launch booted com.opg.game
```

- **`npm run ios:sync` is mandatory before the first build.** `platforms/ios/www`
  is a *folder reference* in the Xcode project and is git-ignored, so a fresh
  checkout has nothing to copy into the app bundle until you sync. The app shows
  a "run `npm run ios:sync`" message instead of the game if you skip it.
- Bundle id `com.opg.game`, display name **OPG**, deployment target **iOS 15**,
  iPhone and iPad.
- Signing is **off** (`CODE_SIGN_STYLE = Manual`, empty identity and team), so it
  builds and runs on the Simulator with no Apple account. To run on a real
  device, select your team in Xcode's Signing & Capabilities tab.
- Landscape only (both directions), status bar and home indicator hidden,
  `UIRequiresFullScreen`, and the web view extends under the safe area with the
  game's own `#05070d` behind it.
- The bridge injected at document start is
  `window.OPG_NATIVE = { ios: true, setFullscreen() {}, isFullscreen() { return true } }`.
  There is deliberately **no `quit`** — iOS apps do not exit themselves — and the
  game hides its Quit button when the key is absent.

### Why the bundle is served over `opg://` and not `file://`

`platforms/ios/OPG/BundleSchemeHandler.swift` serves `www/` over a private
`opg://game/` scheme through `WKURLSchemeHandler`.

This is a deliberate change from a plain
`loadFileURL(_:allowingReadAccessTo:)`. WKWebView gives every `file://`
document an opaque origin, and the Vite build's entry point is a
`<script type="module">`, which is fetched with CORS. Under `file://` it fails
to load **with no JavaScript error at all** — the page just sits on the HTML
boot splash for ever. (Confirmed on the iPhone 16 Pro simulator: the module
script and its `modulepreload` link both raise resource errors and nothing else
happens.)

The scheme handler is public API, needs no entitlement and no dependency, and
gives the page a real origin, so ES modules, `fetch`/XHR, `localStorage`,
WebAudio and ranged media requests all behave as they do in a browser. It only
serves files inside the bundled `www` folder and rejects any path that escapes
it.

### Project layout

`platforms/ios/OPG.xcodeproj/project.pbxproj` is written by hand — there is no
XcodeGen and no CocoaPods. One application target, one shared scheme (`OPG`, in
`xcshareddata`), three Swift files, an `Info.plist`, an asset catalog, and the
`www` folder reference. Adding a Swift file means adding a `PBXFileReference`, a
`PBXBuildFile` and entries in the group and the Sources phase; it is small
enough to edit by hand, or you can just drag the file in from Xcode.

In Debug builds the web view mirrors `console.*`, uncaught errors and failed
resource loads into the device log, plus a one-line shell report:

```bash
xcrun simctl spawn booted log stream --predicate 'process == "OPG"' | grep 'OPG\['
```

---

## 3. Android

> **This target cannot be built on the machine this project was developed on:
> the Android SDK is not installed there.** Everything below is written and
> complete, but unlike the other four it has not been compiled or run. Expect to
> fix nothing, but check it on first build rather than assuming.

```bash
npm run android:sync     # build the web bundle -> app/src/main/assets/www
cd platforms/android
gradle wrapper           # once, to create gradlew + gradle-wrapper.jar
./gradlew assembleDebug  # app/build/outputs/apk/debug/app-debug.apk
```

Or, with a device or emulator attached:

```bash
npm run android:run
```

Opening `platforms/android` in Android Studio works too, and Studio will create
the Gradle wrapper for you.

- Only `gradle/wrapper/gradle-wrapper.properties` is committed (Gradle 8.9). The
  wrapper **jar and scripts are binaries and are git-ignored**, so run
  `gradle wrapper` once, or let Android Studio do it, before `./gradlew` exists.
- `minSdk 24`, `targetSdk 35`, `compileSdk 35`, app id `com.opg.game`, Kotlin,
  AGP 8.7.
- `assembleRelease` produces an **unsigned** APK — there is no signing config in
  the repo. Add your own keystore before shipping.
- Landscape only (`sensorLandscape`), immersive-sticky full screen, drawn under
  the display cutout, hardware accelerated, screen kept on, no zoom, no text
  selection, no overscroll glow.
- **No `INTERNET` permission**: the whole game comes out of the APK's own assets.

The bundle is served by `WebViewAssetLoader` over
`https://appassets.androidplatform.net/www/` rather than
`file:///android_asset/`, for the same origin reasons as iOS — and it makes
ranged audio requests work properly.

The bridge is a `@JavascriptInterface` object bound as `window.OPG_NATIVE`
before any page script runs, with `setFullscreen` / `isFullscreen` / **`quit`**
(Android apps may exit, so the in-game Quit button appears here). A
document-start script adds the `android: true` flag where the WebView supports
it.

---

## 4. Icons

Every icon for all three shells is drawn from the game's own palette by

```bash
npm run icons          # python3 tools/gen_icons.py
```

which writes `platforms/electron/build/icon.{png,ico}`, the iOS
`AppIcon.appiconset`, and the Android legacy + adaptive launcher icons. The
generated files are committed, so you only need to re-run this if you change the
artwork. electron-builder converts `icon.png` to `.icns` for macOS itself.

---

## 5. Keeping the native shells in step

```bash
node tools/sync-native.mjs ios | android | all
```

wipes the destination and copies `dist/` into `platforms/ios/www/` and
`platforms/android/app/src/main/assets/www/`. Both destinations are git-ignored:
they are build output, never edit them. **Re-run a sync after every web build**
or the native apps will keep running the previous bundle.

---

## 6. Verified status

| Target | Status |
|---|---|
| macOS (Electron) | Built, launched and screenshotted; bridge and real fullscreen toggling verified; `--dir` package runs |
| Windows (Electron) | Configured, not built here (needs Windows or Wine) |
| Linux (Electron) | Configured, not built here |
| iOS | Built with `xcodebuild`, installed and run on the iPhone 16 Pro simulator; WebGL, Web Audio, touch, landscape and `localStorage` all confirmed |
| Android | Complete but **never compiled** — no Android SDK on the development machine |

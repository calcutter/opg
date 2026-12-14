# OPG

Survive five minutes in a mountain village. Each run starts at a crossroads. Follow the roads to new cottages, raid the crates and keep moving as the skeletons close in.

## Play

Open [dist/index.html](dist/index.html) in a desktop browser on macOS, Windows or Linux. The built file contains the game, fonts and sound synthesis and can run offline. To make it from a fresh checkout, run `npm ci` and `npm run build` in this folder with Node 22.12+ and npm.

| Action | Desktop | Landscape phone |
| --- | --- | --- |
| Move | WASD or arrows | Drag on the left |
| Aim and attack | Move the mouse and hold the left button, or hold Space | Drag on the right |
| Select weapon | 1, 2, 3 or click a slot | Tap a slot |
| Pause | Esc or pause button | Pause button |

Break crates and walk nearby to collect supplies. The first three crates give you the handgun, flashlight and shotgun in that order. The flashlight follows your aim automatically. The shovel has unlimited uses and comes back when a gun runs dry. Injured players can recover health from heart pickups.

Settings adjusts music and sound effects independently. Fullscreen is available in desktop browsers that support it. Sound starts on the first interaction. The game pauses when it loses focus.

## Develop and test

- `npm run dev` starts Vite in this folder. Phaser 3.90 is installed through [Phaser's npm setup](https://phaser.io/oss/docs/phaser/getting-started/installation). The virtual canvas is 1440 × 900.
- `npm test` runs the Chrome smoke suite via Playwright. It covers settings, mouse and keyboard combat, pickups, pause, replay, two simultaneous touches and the portrait guard. The suite advances the timer and sets health to zero to test both end screens quickly. These hooks are omitted from production.
- `npm run sync` rebuilds the game and copies it into both Capacitor projects. Run this after any changes to the web game.

### iOS

Run `npx cap open ios` after syncing. Select the App scheme and an iPhone simulator in Xcode and press Run. The app uses landscape orientation. Device builds require a signing team.

For a command-line simulator build on macOS with Xcode, use a booted iPhone simulator and replace `booted` with its UDID if more than one simulator is running.

```sh
xcodebuild -project ios/App/App.xcodeproj -scheme App \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$PWD/.checks/Derived" \
  -clonedSourcePackagesDirPath "$PWD/.checks/packages" CODE_SIGNING_ALLOWED=NO build
xcrun simctl install booted .checks/Derived/Build/Products/Debug-iphonesimulator/App.app
xcrun simctl launch --terminate-running-process booted game.opg.astra
```

### Android

Run `npx cap open android` after syncing or use `cd android && ./gradlew :app:assembleDebug` with JDK 21 and Android SDK platform 36 and build tools 35.0.0. The debug APK is in `android/app/build/outputs/apk/debug/`. This machine uses a local SDK in the ignored `.checks/sdk` directory because the system copy is incomplete.

## Art and audio

The title landscape, pixel logo, terrain, characters, props, particles and lightmaps are drawn in code. The village uses a generated 4800 × 3200 world, a Phaser tilemap, obstacle-aware navigation and a dynamic night layer. The stream is shallow and walkable. The five-minute score *Blue Vigil* and effects are synthesized with Web Audio. The build embeds license notices for Phaser, Capacitor, Press Start 2P and VT323.

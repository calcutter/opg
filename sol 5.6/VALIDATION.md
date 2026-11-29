# Validation record

Validated locally on Apple silicon macOS on 2026-11-28.

- `npm run build` — passed (Vite production bundle).
- `npx electron scripts/smoke-electron.cjs` — passed; menu-to-game transition, canvas capture, and zero renderer exceptions. The captured frame showed a live `04:59` run with HUD, generated world, player, props, loot and lighting.
- `npx cap sync` — passed for iOS and Android.
- `xcodebuild -project ios/App/App.xcodeproj -scheme App -sdk iphonesimulator -configuration Debug -derivedDataPath .build/ios CODE_SIGNING_ALLOWED=NO build` — passed; app at `.build/ios/Build/Products/Debug-iphonesimulator/App.app`.
- `./gradlew assembleDebug -g .build/gradle` — passed with Java 21 and local Android Platform 36; APK at `android/app/build/outputs/apk/debug/app-debug.apk`.

Native store distribution still requires the developer's signing identities. Windows and Linux packaging are configured through Electron Builder and should be produced on their respective hosts or CI runners.

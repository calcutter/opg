#!/usr/bin/env bash
# OPG — build every platform shell from one place.
#
# Usage:
#   tools/build_all.sh [targets...]
#
# Targets (default: web mac cap ios android):
#   web       npm run build                      -> dist/
#   mac       npm run dist:mac                   -> release/OPG-*-mac-*.dmg / .zip  (unsigned)
#   win       npm run dist:win                   -> release/OPG-*-win-x64.exe        (nsis + portable)
#   linux     npm run dist:linux                 -> release/OPG-*-linux-*.AppImage / .deb
#   cap       npx cap sync                       -> copies dist/ into ios/ and android/
#   ios       xcodebuild for the iOS simulator    -> ios/DerivedData/.../App.app
#   android   gradlew assembleDebug              -> android/app/build/outputs/apk/debug/app-debug.apk
#   icons     python3 tools/gen_icons.py         -> build/icon.*, public/favicon.png, native icons
#   all       everything above that can run on this machine
#
# Environment:
#   JAVA_HOME   JDK 21+ for the Android build. Defaults to Android Studio's bundled JBR when present.
#   ANDROID_HOME / ANDROID_SDK_ROOT   Android SDK (default ~/Library/Android/sdk).
#   IOS_SIM     simulator name for `ios` (default "iPhone 17 Pro"); used only for the optional install step.
#   IOS_RUN=1   also boot the simulator, install and launch the app after building.
#
# Every step is guarded: a missing tool (xcodebuild, Android SDK, Pillow...) skips that
# step with a message instead of failing the whole run. Exit status is non-zero if any
# requested step actually failed.
set -u
cd "$(dirname "$0")/.."
ROOT="$(pwd)"

if [ $# -eq 0 ]; then set -- web mac cap ios android; fi
if [ "$1" = "all" ]; then set -- icons web mac win linux cap ios android; fi

FAILED=()
say()  { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }
skip() { printf '\033[2m    skip: %s\033[0m\n' "$*"; }
fail() { printf '\033[1;31m    FAILED: %s\033[0m\n' "$*"; FAILED+=("$1"); }

JBR="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
export JAVA_HOME="${JAVA_HOME:-$JBR}"
export ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
export ANDROID_SDK_ROOT="$ANDROID_HOME"

for target in "$@"; do
  case "$target" in
    icons)
      say "icons"
      if python3 -c "import PIL" 2>/dev/null; then python3 tools/gen_icons.py || fail icons
      else skip "python3 + Pillow not available"; fi ;;
    web)
      say "web build (vite)"
      npm run build || fail web ;;
    mac)
      say "Electron macOS (dmg + zip, unsigned)"
      if [ "$(uname -s)" = "Darwin" ]; then npm run dist:mac || fail mac
      else skip "macOS targets can only be built on macOS"; fi ;;
    win)
      say "Electron Windows (nsis + portable)"
      npm run dist:win || fail win ;;
    linux)
      say "Electron Linux (AppImage + deb)"
      npm run dist:linux || fail linux ;;
    cap)
      say "Capacitor sync"
      [ -d dist ] || npm run build
      npx cap sync || fail cap ;;
    ios)
      say "iOS simulator build"
      if ! command -v xcodebuild >/dev/null; then skip "xcodebuild not found"; continue; fi
      [ -d ios/App ] || { skip "ios/ not present (run: npx cap add ios --packagemanager SPM)"; continue; }
      [ -d ios/App/App/public ] || npx cap sync ios
      if xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug \
           -destination 'generic/platform=iOS Simulator' -derivedDataPath ios/DerivedData \
           CODE_SIGNING_ALLOWED=NO build -quiet; then
        APP="$ROOT/ios/DerivedData/Build/Products/Debug-iphonesimulator/App.app"
        echo "    built: $APP"
        if [ "${IOS_RUN:-0}" = "1" ]; then
          SIM="${IOS_SIM:-iPhone 17 Pro}"
          xcrun simctl boot "$SIM" 2>/dev/null || true
          xcrun simctl bootstatus "$SIM" -b >/dev/null 2>&1 || true
          xcrun simctl install "$SIM" "$APP" && xcrun simctl launch "$SIM" com.opg.fable51 || fail ios
          open -a Simulator || true
        fi
      else fail ios; fi ;;
    android)
      say "Android assembleDebug"
      [ -d android ] || { skip "android/ not present (run: npx cap add android)"; continue; }
      [ -d "$ANDROID_HOME" ] || { skip "Android SDK not found at $ANDROID_HOME"; continue; }
      [ -x "$JAVA_HOME/bin/java" ] || { skip "JAVA_HOME ($JAVA_HOME) has no java; need JDK 21+"; continue; }
      [ -d android/app/src/main/assets/public ] || npx cap sync android
      if (cd android && ./gradlew assembleDebug); then
        echo "    built: $ROOT/android/app/build/outputs/apk/debug/app-debug.apk"
      else fail android; fi ;;
    *)
      echo "unknown target: $target"; FAILED+=("$target") ;;
  esac
done

echo
if [ ${#FAILED[@]} -gt 0 ]; then
  printf '\033[1;31mFailed: %s\033[0m\n' "${FAILED[*]}"; exit 1
fi
echo "All requested targets done."

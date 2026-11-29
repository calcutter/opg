# OPG

A self-contained top-down mountain-village survival shooter built with Phaser 3, Vite, Electron and Capacitor. Survive the five-minute night until sunrise using a shovel, handgun and shotgun.

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:5173`. Desktop controls are WASD/arrow keys to move, mouse to aim, and left-click or Space to attack. Escape pauses. Touch devices receive two virtual sticks and must be held in landscape.

## Production builds

```bash
npm run build
npm run desktop
npm run package:desktop
npm run mobile:sync
```

Desktop targets are macOS (`dmg`, `zip`), Windows (`nsis`, portable), and Linux (`AppImage`, `deb`). Capacitor projects in `ios/` and `android/` are generated from the same `dist/` bundle. Platform SDKs and signing identities are still required to create signed store binaries.

Android builds require Java 21 and Android Platform 36. iOS builds require Xcode 26 or newer. See `VALIDATION.md` for the exact locally verified commands and artifacts.

## Architecture

- `src/scenes/` — boot, menu, settings, game, HUD and results.
- `src/game/` — generated textures and synthesized audio.
- `src/gameplay/` — procedural world and combat helpers.
- `src/ui/` — mobile virtual controls.
- `electron/` — cross-platform desktop host.

No external runtime art or audio is required; the visual set and soundtrack are generated locally in the browser.

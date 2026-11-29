# OPG

A top-down horde survival shooter. Night has fallen on a mountain village and the dead are clawing their way out of the
ground. Survive **5 minutes until sunrise**.

Built with **Phaser 4.2.1** (Vite template, plain JS). All art is generated procedurally at runtime, and all SFX and
music are synthesized offline by a pure-Node DSP script. There are no third-party assets.

## Play

| | Desktop | Mobile (landscape) |
|---|---|---|
| Move | WASD / arrows | Left thumb stick |
| Aim / attack | Mouse, hold left button | Right thumb stick (fires while pushed) |
| Switch weapon | 1 2 3, Q, mouse wheel | Tap the weapon panel |
| Pause | Esc / P | Pause button |

Gamepads work too.

- **Shovel**: your default weapon with infinite uses. A wide melee swing with heavy knockback. It also smashes crates.
- **Handgun**: fast fire, weak damage. **Shotgun**: short range, wide spread, slow, devastating.
- **Crates**: scattered around the village. Break them for guns, ammo and health. One crate hides a **flashlight**,
  which cuts a long beam through the dark.
- **Enemies**: zombies, then skeletons (from 1:00) and brutes (from 2:30), rising from the earth around you. Every
  minute brings a surge.
- **Dawn**: the night slowly gives way to dawn. At 5:00 the sun rises and the dead crumble.

The map is procedurally generated every run: a village square with a well, houses, barns, a chapel with a graveyard,
dirt roads, a stream with bridges, pine forests, rocks, boulders and a cliff border. It is 120×76 tiles (4×4 screens).

## Develop

```bash
npm install
npm run dev          # http://localhost:8080
npm run build        # dist/
```

Debug URL params:
- `?scene=Game` skips the menu, and `?seed=N` fixes the map.
- `?god=1` makes you invulnerable, and `?give=all` gives every weapon plus the flashlight.
- `?start=240` starts at that second, and `?fast=10` speeds up the clock.
- `?touch=1` forces touch controls, and `?physdebug` shows physics bodies.

Dev scenes: `?scene=ArtTest|AudioTest|WorldTest|FxTest`.

Tools:
- `npm run gen:audio` regenerates every WAV in `public/assets/audio/`.
- `node tools/shot.mjs` takes headless Chrome screenshots and runs smoke tests.
- `tools/bot.js` is a kiting bot for automated difficulty runs.

## Platforms

Electron runs on macOS, Windows and Linux; Capacitor 8 runs on iOS and Android. See [docs/PLATFORMS.md](docs/PLATFORMS.md).

```bash
npm run dist:mac     # release/OPG-1.0.0-mac-universal.dmg
npm run dist:win     # release/OPG-1.0.0-win-x64.exe / .zip
npm run dist:linux   # release/OPG-1.0.0-linux-x86_64.AppImage / .tar.gz
npm run ios:sim      # build + install + launch on an iOS simulator
npm run android:build
```

Android needs the `android-36` SDK platform, which isn't installed on the build machine yet:
`sdkmanager "platforms;android-36" "build-tools;36.0.0"`.

## Code map

| Path | What |
|---|---|
| `PLAN.md` | Design + architecture contract |
| `src/game/` | Config, constants (all tunables), settings, platform detection, RNG |
| `src/gfx/` | Procedural textures (characters, tiles, props, buildings, FX, UI) |
| `src/audio/AudioManager.js` | SFX/music playback with throttling, volume settings |
| `tools/gen-audio.mjs`, `tools/audio/` | Offline synthesizer for all SFX + 2 music loops |
| `src/world/` | `MapGen` (pure data), `World` (tilemap, obstacles, y-sorting), `GroundBaker` (blended ground) |
| `src/fx/` | `Lighting` (multiply lightmap, dawn cycle, torches, flashlight cone), `Fog` (parallax), `Particles` |
| `src/entities/` | Player, Weapons, Enemies (flow-field pathing, spawner), Crates & pickups |
| `src/input/` | Unified Controls, VirtualJoystick |
| `src/scenes/` | Boot, Menu, Settings, Game, HUD, Pause, GameOver (+ `dev/` test scenes) |
| `src/ui/` | Buttons, sliders, toggles, panels, theme |
| `electron/`, `ios/`, `android/`, `capacitor.config.json` | Native shells |

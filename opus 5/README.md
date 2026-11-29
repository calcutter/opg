# OPG — Survive the Night

A top-down night-survival horde shooter. You are alone in a mountain village when the
dead start climbing out of the ground. **Survive five minutes and the sun comes up.**

Built with **Phaser 3.90 + Vite + TypeScript**. Every texture, sound effect and music
track in this project is **generated procedurally from scratch** by the scripts in
`tools/` — nothing is downloaded, sampled or borrowed.

![OPG](docs/screenshot.png)

## Play it

```bash
npm install && npm run dev
```

Then open the printed URL. Or run it as a desktop app:

```bash
npm run electron
```

## Controls

| | Desktop | Touch |
|---|---|---|
| Move | `WASD` / arrows | left stick |
| Aim | mouse | right stick |
| Attack | left click / `space` | right stick (hold) |
| Swap weapon | `Q` / `E` / `Tab` / wheel | on-screen button |
| Flashlight | `F` | on-screen button |
| Pause | `Esc` / `P` | on-screen button |

## The game

- **5120 x 3200 procedurally generated village** (~3.5 screens square), different every run:
  noise-driven alpine biomes, a meandering stream with bridges, 6-10 buildings on
  flattened plots joined by an A*-routed gravel path network, and ~2200 scattered props.
- **Three weapons.** The shovel is your infinite-ammo fallback — a heavy 112° arc swing
  that sends bodies flying. The handgun is fast and weak. The shotgun is a short-range
  cannon that makes you wait for it. All three are found in crates you smash open.
- **The horde** climbs out of the soil around you: slow tanky zombies, fast fragile
  skeletons from 45s, and hulking brutes from 150s. The spawn rate ramps from 0.9/s to
  7/s with a deliberate lull at the halfway mark, and surges that announce themselves.
- **Dynamic lighting.** A two-pass screen-space composite — darkness carved away by every
  light, plus a warm additive pass — over a colour-grading post pipeline that takes the
  whole frame from cold blue midnight through amber dawn. Find the flashlight and you cut
  a real beam through the dark.
- **Three layers of parallaxing fog**, thinning as dawn arrives.

## Project layout

```
src/config.ts            every balance number in one place
src/assets.manifest.json the asset contract: sizes, origins, collision bodies, audio specs
src/core/                events, types, input, audio bus, settings, RNG
src/world/               map generation, tilemap + prop rendering, A*
src/entities/            player, enemies, crates and pickups
src/weapons/             arsenal, melee arcs, projectiles
src/fx/                  lighting, fog, particles, colour grade, day cycle
src/ui/ + src/scenes/    HUD, menus, and the scene graph
tools/gen_art.py         generates all 79 PNGs
tools/gen_audio.py       generates all 50 SFX and both music tracks
```

Regenerate every asset with `npm run assets`.

## Tooling

This project ships its own verification harness, which runs the real game headlessly:

```bash
node tools/smoke.mjs                 # 23 functional checks across the whole game loop
node tools/playtest.mjs --secs 90    # drives synthetic input, prints a live state timeline
node tools/shot.mjs out.png --click 720,504 --hold 6000   # screenshot + console capture
node tools/bench.mjs                 # A/B frame-time cost per system
```

Debug hooks: `?seed=N` for a reproducible map, `?t=265` to jump the clock, `?touch=1` to
force the virtual joysticks, `?debug=1` for physics bodies, `?fxdemo=1` for the particle
gallery.

## Platforms

All five targets are web views around the same `dist/` bundle, with **no Capacitor and no
CocoaPods** — everything builds from a bare checkout with Node and Xcode. See
[docs/BUILDING.md](docs/BUILDING.md).

| Platform | Shell | Status |
|---|---|---|
| macOS | Electron | built and verified here |
| iOS | hand-written `WKWebView` Xcode project | built, installed and verified on the Simulator |
| Windows | Electron | configured, not buildable on this machine |
| Linux | Electron | configured, not buildable on this machine |
| Android | hand-written `WebView` Gradle project | complete, needs the Android SDK to compile |

See [docs/DESIGN.md](docs/DESIGN.md) for the full design.

# OPG — fable 5.1 attempt

![gameplay](opg.gif)

Top-down survival shooter built with [Phaser 3.90](https://phaser.io) and Vite.
Survive five minutes of night in a mountain village while zombies, skeletons and
brutes claw their way out of the ground. Dawn breaks at 5:00 and you win.

## Play

```bash
npm install
npm run dev        # http://localhost:5181
```

Desktop: `WASD`/arrows move, mouse aims, left mouse / `Space` attacks, `Q`, `Tab`
or mouse wheel cycles weapons, `1 2 3` select, `F` toggles the flashlight, `Esc`
pauses. Phones (landscape only): left stick moves, right stick aims and fires when
pushed hard, on-screen buttons swap weapon / toggle flashlight / pause.

Weapons: the shovel is always there (wide arc, hits several enemies). Crates drop
a handgun (fast, weak), a shotgun (slow, eight pellets, brutal up close), ammo,
medkits, and one flashlight per night that cuts a long cone through the dark.

URL flags for development: `?skipmenu=1`, `?seed=123`, `?t=<ms>` (start late in
the night), `?bot=1` (autopilot), `?debug=1` (physics bodies), `?touch=1` (force
virtual joysticks), `?dev=world|combat|light|ui` (standalone test scenes).

## Platforms

See [PLATFORMS.md](PLATFORMS.md) for the exact commands and caveats.

| Target | Shell | Command | Verified on this Mac |
|---|---|---|---|
| Web | Vite | `npm run build` → `dist/` | yes (Chromium) |
| macOS | Electron | `npm run electron`, `npm run dist:mac` (unsigned dmg/zip) | yes |
| Windows / Linux | Electron | `npm run dist:win`, `npm run dist:linux` | configured, not built here |
| iOS | Capacitor 8 (Swift Package Manager, no CocoaPods) | `npm run cap:sync`, `npm run ios` | yes, iPhone 17 Pro simulator |
| Android | Capacitor 8 | `npm run cap:sync`, `npm run android` | debug APK builds; ran on an emulator |

## How it is built

* `src/config.js` is the single contract: virtual resolution (1440×900), tile
  ids, depths, the texture/audio manifests and all tuning numbers.
* `tools/gen_env.py`, `tools/gen_chars.py`, `tools/gen_audio.py` generate every
  texture, sound effect and both music tracks procedurally (numpy + Pillow,
  ffmpeg for encoding). `npm run assets` regenerates everything.
* `src/world/MapGenerator.js` is pure seeded data: a cliff ring, a meandering
  stream with bridges, a plaza with a well, cobblestone roads, ten buildings,
  fenced yards, a graveyard, forests, rocks, 34 torches and 44 crate spots, with
  a flood fill guaranteeing the whole map is reachable. `WorldBuilder.js` turns
  it into a tilemap (animated water) plus static bodies.
* `src/fx/Lighting.js` renders a lightmap into a RenderTexture every frame
  (ambient colour keyed from deep night through purple and orange to daylight,
  additive torch / player / flashlight / muzzle stamps) and multiply-blends it
  over the world. `DawnPipeline.js` is a post-FX colour grade on the camera and
  `Fog.js` drives three parallax fog layers in the foreground.
* `src/entities/*` and `src/weapons/*` hold the player (regen, i-frames,
  knockback), three enemy types that rise from dirt mounds, the spawner's
  five-minute difficulty curve with waves, crates with a drop table, pickups and
  the three weapons. `Particles.js` has a dozen pooled emitters for muzzle
  flashes, shells, blood, bone, dirt, wood chips, smoke, sparks and sparkles.
* `HudScene` runs on top of `GameScene` and owns input (keyboard + mouse or two
  floating virtual joysticks), the HUD, pause and messages; `MenuScene`,
  `SettingsScene` (SFX / music volume, fullscreen on desktop, persisted) and
  `GameOverScene` complete the loop.

Built overnight by Claude Fable 5.1 from a single prompt ([../prompt.md](../prompt.md)),
using one planning session plus eight parallel implementation agents (two art
generators, audio, world, combat, lighting, UI, platform shells) and an
integration pass.

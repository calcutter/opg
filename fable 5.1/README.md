# OPG — fable 5.1 attempt

Top-down survival shooter built with [Phaser 3.90](https://phaser.io) and Vite.
Survive five minutes of night in a mountain village while zombies, skeletons and
brutes claw their way out of the ground. Dawn breaks at 5:00 and you win.

## Play

```bash
npm install
npm run dev        # http://localhost:5181
```

Desktop: `WASD`/arrows move, mouse aims, left mouse / `Space` attacks, `Q` or
mouse wheel cycles weapons, `1 2 3` select, `F` toggles the flashlight, `Esc`
pauses. Phones (landscape only): left stick moves, right stick aims and fires
when pushed hard, on-screen buttons swap weapon / flashlight / pause.

URL flags for development: `?skipmenu=1`, `?seed=123`, `?debug=1`,
`?touch=1` (force virtual joysticks), `?dev=world|combat|light|ui` (standalone
test scenes).

## Platforms

See [PLATFORMS.md](PLATFORMS.md) for the exact commands.

| Target | Shell | Command |
|---|---|---|
| Web | Vite | `npm run build` → `dist/` |
| macOS / Windows / Linux | Electron + electron-builder | `npm run electron`, `npm run dist:mac` … |
| iOS / Android | Capacitor 8 (SPM, no CocoaPods) | `npm run cap:sync`, then `npm run ios` / `npm run android` |

## How it is built

* `src/config.js` is the single contract: virtual resolution (1440×900), tile
  ids, depths, the texture/audio manifests and all tuning numbers.
* `tools/gen_env.py`, `tools/gen_chars.py`, `tools/gen_audio.py` generate every
  texture, sound and music track procedurally (numpy + Pillow, ffmpeg for
  encoding). `npm run assets` regenerates them.
* `src/world/MapGenerator.js` is pure data (seeded): cliff ring, stream with
  bridges, plaza, roads, buildings, forests, torches and crate spots.
  `WorldBuilder.js` turns it into a tilemap plus static bodies.
* `src/fx/Lighting.js` renders a lightmap into a RenderTexture (ambient colour
  keyed from deep night to daylight, additive torch/player/flashlight stamps)
  that is multiply-blended over the world; `Fog.js` adds three parallax fog
  layers in the foreground.
* `src/entities/*` and `src/weapons/*` hold the player, enemies, spawner
  difficulty curve, crates, pickups and the shovel / handgun / shotgun.
* `HudScene` runs on top of `GameScene` and owns input (keyboard+mouse or two
  virtual joysticks), the HUD, pause and messages; `MenuScene`, `SettingsScene`
  and `GameOverScene` complete the loop.

Built overnight by Claude Fable 5.1 from a single prompt ([../prompt.md](../prompt.md)).

# OPG — Design & Architecture Plan

Top-down night-survival horde shooter set in a mountain village. Survive 5:00 until sunrise.
Engine: **Phaser 4** (official `@phaserjs/create-game` Vite template, JavaScript). Physics: Arcade.
Wrappers: **Electron** (macOS / Windows / Linux) and **Capacitor** (iOS / Android).

> Phaser 4 API differs from Phaser 3 in places (FX → Filters, DynamicTexture/RenderTexture need
> `.render()` after draw batches, some pipelines removed). When unsure, CHECK
> `node_modules/phaser/types/phaser.d.ts` and `node_modules/phaser/src/` — do not guess from Phaser 3 memory.
> All code is plain ES modules (`.js`), no TypeScript.

---------------------------------------------------------------------------------------------------
## 1. Game design (executive decisions)

| Item | Decision |
|---|---|
| Virtual resolution | 1440×900, `Phaser.Scale.EXPAND` (fills phone aspect ratios w/o letterbox; min 1440×900 virtual), `autoCenter: CENTER_BOTH`. All HUD anchors use `scene.scale.width/height` and listen to `resize`. |
| Tile size | 48 px. Map = 120 × 76 tiles = 5760 × 3648 px (4 × 4 screens). |
| Run length | 300 s. Night → dawn colour ramp; at 300 s = sunrise = VICTORY. |
| Player | 5 HP-ish scale: `maxHp = 100`. Speed 240 px/s. Contact damage from enemies with 0.6 s per-enemy cooldown; 0.5 s i-frames after a hit (flash). Circle body r=14. |
| Shovel (default, infinite) | Melee arc 110°, range 70 px, 0.42 s cooldown, 34 dmg, knockback 380. Visual: shovel sprite sweeps from −55° to +55° relative to aim over 0.16 s, plus white arc "swoosh" sprite. Also breaks crates. |
| Handgun | 9 dmg, 0.13 s cooldown (auto-fire while held), bullet 950 px/s, range 650 px, spread ±3°. Ammo pickup +36, max 120. Muzzle flash + shell casing particle. |
| Shotgun | 7 pellets × 14 dmg, spread 42° cone, pellet speed 800, range 320 (pellets fade), 0.85 s cooldown, knockback 260/pellet. Ammo pickup +8, max 40. Big muzzle flash, camera shake 0.004. |
| Weapon switching | Picking up a gun weapon switches to it. When ammo hits 0 → auto-switch to the other gun if it has ammo, else shovel. Desktop: `1/2/3`, `Q` cycle, mouse wheel. Mobile: weapon button in HUD cycles. |
| Crates | ~45 crates scattered (not inside buildings). 30 HP; break with any weapon → wood-splinter particles + drop. Drop table: handgun 30 %, shotgun 22 %, health (+30) 25 %, nothing-but-coins/empty 23 %. **Flashlight** is a guaranteed drop from one crate chosen at random ≥ 900 px from spawn, and its crate glints subtly. First gun drop of each type gives the weapon + ammo; later drops give ammo. Pickups bob + glow; auto-collect on overlap (r=26). |
| Flashlight | Once picked up: permanent wide cone light (60° wide, 520 px long) pointing in aim direction, in addition to small player light. |
| Enemies | **Zombie**: hp 60, speed 70→95 (ramps), dmg 12, green/grey, shambles (slight sway). **Skeleton**: hp 30, speed 115→140, dmg 8, bone-white, appears from 60 s on. **Brute zombie** (big): hp 260, speed 55, dmg 25, scale 1.6, from 150 s on, rare. All rise from ground: 0.9 s emerge (dirt-mound sprite + dirt particles, enemy fades/scales in, invulnerable & harmless while rising). Death: bone/gore particles, corpse fades. Simple separation steering so they don't fully stack; Arcade collide with obstacles + each other (group self-collide is ok up to ~200 bodies). |
| Spawning | Spawn ring 520–900 px from player (mostly off-screen), on walkable tile, not in water/building, ≥ 120 px from torches is NOT required. Rate: `interval = lerp(1.6 s, 0.22 s, t^0.8)`, batch size grows 1→4; cap alive enemies 40 → 180. Small "wave surge" every 60 s (burst of 12–20 around player + HUD banner "THEY RISE"). Last 20 s: spawning stops, existing horde keeps coming (tension → relief). At victory all enemies crumble to dust in sunlight. |
| Lighting | Lightmap approach (section 4). Ambient night = `#0b1030` @ ~0.12 brightness → pre-dawn purple → dawn orange → day `#ffffff`. Player light r=150 (soft), torches r=230 flicker warm orange, ~22 torches. Muzzle flashes = short bright lights. |
| Fog | 3 parallax TileSprite layers above the world (scrollFactor 1.05, 1.15, 1.3 visual shift via tilePosition), additive soft grey-blue, drifting, alpha fades out as dawn arrives. |
| Map | Procedural each run (seeded RNG, seed shown in pause menu). See section 3. |
| Score | Kills + time survived shown on end screen; best time/kills in localStorage. |
| Settings | SFX volume, Music volume (0–100 sliders), Display: Fullscreen / Windowed (desktop only — hidden on touch / Capacitor). Persist in `localStorage['opg.settings']`. |
| Pause | Esc / P on desktop, pause button top-right on mobile. Resume / Settings / Quit to menu. Game also auto-pauses on `blur`/visibilitychange. |

## 2. Project layout (`opus 5.5/`)

```
index.html                 # from template; viewport meta for mobile, no-scroll, safe-area css
vite/                      # template vite configs (base: './' so Electron/Capacitor file:// works)
public/assets/audio/*.m4a|*.wav # generated by tools/gen-audio.mjs (committed)
public/style.css
src/main.js                # creates Phaser.Game (config in src/game/config.js)
src/game/config.js         # Phaser config: 1440x900, EXPAND, arcade, scene list
src/game/constants.js      # ALL tunables + texture/audio/event keys (single source of truth)
src/game/settings.js       # load/save settings, apply volumes, fullscreen helper (Electron/Phaser)
src/game/platform.js       # isTouch, isCapacitor, isElectron, isDesktop
src/game/rng.js            # seeded RNG (mulberry32) + helpers
src/gfx/textures.js        # generateTextures(scene): procedural canvas art for every texture key
src/audio/AudioManager.js  # play(key, opts) w/ volume, pitch variance, throttling; music control
src/world/MapGen.js        # pure data generation (no Phaser) → MapData
src/world/World.js         # builds tilemap, obstacles, depth sorting, colliders from MapData
src/fx/Lighting.js         # lightmap system
src/fx/Fog.js              # parallax fog layers
src/fx/Particles.js        # particle presets (muzzle, blood, bones, splinters, dirt, sparks, dust)
src/entities/Player.js
src/entities/Weapons.js    # weapon defs + firing logic, Bullet pool
src/entities/Enemies.js    # Enemy class + EnemyManager (pool, AI, spawner)
src/entities/Crates.js     # crates + pickups
src/input/Controls.js      # unified input: keyboard/mouse OR touch twin-stick → {moveX,moveY,aimAngle,firing,switch}
src/input/VirtualJoystick.js
src/scenes/Boot.js         # generate textures, load audio, → Menu
src/scenes/Menu.js         # title "OPG", Start, Settings, animated night backdrop
src/scenes/Settings.js     # overlay scene, launched from Menu or Pause
src/scenes/Game.js         # gameplay orchestrator
src/scenes/HUD.js          # runs in parallel over Game
src/scenes/Pause.js
src/scenes/GameOver.js     # handles both victory and defeat (data: {victory, time, kills})
tools/gen-audio.mjs        # node script: synthesises all SFX + music → public/assets/audio
electron/main.cjs, electron/preload.cjs
capacitor.config.json, ios/, android/
```

## 3. World generation contract (`MapData`)

`generateMap(seed) → MapData` (pure JS, deterministic):
```js
{
  seed, cols: 120, rows: 76, tileSize: 48,
  ground: Int16Array(cols*rows)   // tile index into 'tiles' tileset (see texture contract)
  water:  Uint8Array(cols*rows)   // 1 = stream (impassable unless bridge)
  blocked: Uint8Array(cols*rows)  // 1 = not walkable (water, building footprint, boulders, map border cliffs) — used by spawner/pathing
  buildings: [{x,y,w,h, kind:'house'|'barn'|'chapel', roof:0..2}]  // pixel rects (footprint)
  trees:   [{x,y, kind:'pine'|'oak', scale}]   // pixel centre of trunk
  shrubs:  [{x,y, scale}]
  rocks:   [{x,y, kind:'rock'|'boulder', scale}]
  bridges: [{x,y,w,h, vertical:bool}]
  torches: [{x,y}]
  crates:  [{x,y, flashlight:bool}]
  fences:  [{x,y, horizontal:bool, length}]  // optional decoration w/ collision
  playerSpawn: {x,y}               // village square centre
}
```
Layout: village square near map centre (dirt plaza + well), dirt paths radiating out (random walk/A* corridors), 8–12 buildings around paths, a meandering stream crossing the map top→bottom (or left→right) with 2–3 bridges where paths cross, pine forest density increases toward map edges, mountains/cliff border ring 2 tiles wide (impassable, rocky texture), clearings, rocks, boulders, shrubs, a small graveyard near the chapel (headstones = rocks kind 'grave'). Torches along paths & near buildings; one on the square. All obstacles keep ≥ 2-tile clearance from the spawn.

`World` (Phaser): builds a `Phaser.Tilemaps.Tilemap` from `ground` with tileset texture `tiles`, water tiles animated by offsetting (or swap between two water frames every 400 ms); static physics group for obstacle colliders (building rects, tree trunk circles r≈14·scale, rocks/boulders circles, water tiles via tilemap collision, map border); depth sorting: ground depth 0, decals 1, y-sorted entities (`depth = 10 + y/10`), tree canopies & roofs at depth 5000 + become 45 % transparent when the player is underneath, fog 8000, lightmap 9000, HUD in separate scene.

## 4. Lighting contract (`src/fx/Lighting.js`)

Multiply-blend lightmap:
- A camera-sized `RenderTexture` (scrollFactor 0, depth `DEPTH.LIGHTMAP`, blend `MULTIPLY`), resized on scale `resize`.
- Each frame: fill with ambient colour (from `getAmbient(t)`), then draw every active light with ADD blend using soft radial gradient texture `light_radial` (white→transparent), tinted & scaled; cones use `light_cone` (origin at the narrow end, pointing +X) rotated.
- API:
  ```js
  const L = new Lighting(scene);
  const id = L.addLight({x,y, radius, color:0xffaa55, intensity:1, flicker:0.15, type:'radial'|'cone', angle, follow:gameObject})
  L.updateLight(id, {...}); L.removeLight(id);
  L.flash(x,y,radius,color,durationMs)   // muzzle flash / explosion, auto-removed
  L.setTime(t01)                          // 0 = midnight, 1 = sunrise; drives ambient
  L.update(time, delta)                   // call from Game.update
  ```
- Ambient keyframes (t → colour): 0.0 `#1a2050`·dim, 0.55 `#2a2a60`, 0.8 `#5a3d6e`, 0.92 `#c77a5a`, 1.0 `#ffffff`. Effective darkness at night must still let silhouettes be faintly visible (never pure black: min channel ≈ 0x18).
- Light intensities fade as ambient brightens (torches matter less at dawn).
- Optional: subtle vignette overlay (screen-space texture `vignette`) at depth just below lightmap.

## 5. Texture contract (generated at runtime by `generateTextures(scene)` in Boot)

All drawn with Canvas2D into `scene.textures.addCanvas(key, canvas)` (or `addSpriteSheet` from canvas for frame sheets). Palette: muted night-friendly village colours (they are multiplied by the lightmap, so draw them at *daylight* brightness and saturation). Pixel-art-ish crisp look w/ soft shading. Sprites face **right (+X)** at rotation 0.

| key | size | notes |
|---|---|---|
| `tiles` | 48×48 frames, 16 cols sheet | tileset; frame indices in `TILE` constant: GRASS0..3, GRASS_DARK0..1, DIRT0..2, PATH edges optional, STONE_PLAZA0..1, WATER0, WATER1 (anim frame), CLIFF0..1, FLOWERS0..1, MUD0 |
| `player` | 64×64 | top-down villager w/ hat, hands forward, facing +X |
| `player_hurt` | 64×64 | white silhouette for hit flash (or use tintFill) |
| `shovel` | 56×16 | handle origin left |
| `gun_handgun`, `gun_shotgun` | ~40×14 / 56×14 | held weapon sprites (origin left) |
| `zombie` | 64×64 sheet, 2 frames | arms outstretched forward (+X), frame alt for shamble |
| `skeleton` | 64×64 sheet, 2 frames |
| `brute` | 80×80 sheet, 2 frames |
| `dirt_mound` | 64×48 | emerging hole |
| `corpse_zombie`,`corpse_skeleton` | 64×64 | flat remains |
| `bullet` | 16×6 | bright yellow streak |
| `pellet` | 8×8 |
| `swoosh` | 128×128 | white crescent arc for shovel swing (alpha gradient) |
| `crate` | 44×44 | wooden crate |
| `pickup_handgun`,`pickup_shotgun`,`pickup_ammo_handgun`,`pickup_ammo_shotgun`,`pickup_health`,`pickup_flashlight` | 40×40 | icons readable at small size |
| `house_base`, `house_roof_0..2`, `barn_roof`, `chapel_roof` | generated **per building size** via `makeBuildingTexture(scene, key, w, h, kind, roofVariant)` exported helper | top-down roofs w/ shingles, chimney; base = wall outline/shadow |
| `tree_pine`, `tree_oak` | 160×160 | canopy (drawn over player), `tree_trunk` 32×32 |
| `shrub` | 56×56 |
| `rock` 40×40, `boulder` 96×96, `grave` 32×40 |
| `torch` | 24×40 | post + flame, `torch_flame` 16×24 2-frame |
| `well` | 72×72 |
| `fence_h`, `fence_v` | 48×16 / 16×48 |
| `bridge` | 48×48 planks tile |
| `fog0`,`fog1`,`fog2` | 512×512 tileable soft noise (alpha) |
| `light_radial` | 256×256 radial white gradient (smooth falloff) |
| `light_cone` | 512×256, origin (0, 0.5), cone of 60° with soft edges and distance falloff |
| `vignette` | 512×320 black edges → transparent centre (scaled to screen) |
| `particle_dot` 8×8, `particle_spark` 12×4, `particle_smoke` 32×32, `particle_splinter` 10×4, `particle_bone` 10×6, `particle_blood` 10×10, `particle_dirt` 8×8 | |
| UI: `ui_panel` (9-slice-able 96×96 rounded dark panel w/ border), `ui_button` 320×80, `ui_button_hover`, `ui_slider_track` 400×16, `ui_slider_knob` 36×36, `joystick_base` 200×200, `joystick_knob` 96×96, `btn_weapon` 110×110, `btn_pause` 72×72, `icon_heart` 32×32, `icon_skull` 32×32, `icon_sun` 48×48, `icon_moon` 48×48, `crosshair` 48×48 |
| `menu_bg` | generated scene in Menu (moon, mountain silhouettes, village roofs) – Menu may compose from primitives |

## 6. Audio contract

Generated offline by `tools/gen-audio.mjs` (pure node, writes 16-bit PCM WAV 44.1 kHz mono, music stereo optional) into `public/assets/audio/`. Loaded in Boot via `this.load.audio(key, 'assets/audio/<key>.wav')`.

SFX keys: `sfx_shovel_swing`, `sfx_shovel_hit`, `sfx_handgun`, `sfx_shotgun`, `sfx_empty_click`, `sfx_reload`(weapon pickup cock), `sfx_pickup`, `sfx_health`, `sfx_flashlight` (click), `sfx_crate_break`, `sfx_enemy_hit`, `sfx_zombie_groan` (2 variants: `_1`,`_2`), `sfx_skeleton_rattle`, `sfx_enemy_die`, `sfx_emerge` (dirt rumble), `sfx_player_hurt`, `sfx_player_die`, `sfx_ui_click`, `sfx_ui_hover`, `sfx_wave` (ominous bell toll), `sfx_victory` (rooster-ish fanfare / bright chord), `sfx_footstep` (soft).
Music: `music_night` — ~64–96 s seamless loop, dark folk-horror: low drone, minor-key plucked/music-box melody, sparse percussion, tension rises. `music_menu` — slower, calmer loop variant (~32–48 s). Keep total audio < ~12 MB.

`AudioManager` (singleton via `scene.game.registry` or module): `init(game)`, `sfx(key, {volume, rate, detune(rand cents), throttleMs})`, `playMusic(key, {fade})`, `stopMusic(fade)`, `setSfxVolume(v)`, `setMusicVolume(v)`. Throttle identical sfx (e.g. max 1 enemy_hit per 40 ms) to avoid clipping.

## 7. Events / data flow

- `Game` emits on `this.game.events` (global) so HUD can listen: `EVT.HP_CHANGED(hp,max)`, `EVT.WEAPON_CHANGED({weapon, ammo})`, `EVT.AMMO_CHANGED`, `EVT.KILLS_CHANGED(n)`, `EVT.TIME(t01, secondsLeft)`, `EVT.BANNER(text)`, `EVT.PICKUP(text)` (floating toast), `EVT.GAME_END({victory,time,kills})`.
- Controls: `Controls` exposes `state = {moveX, moveY (normalised), aimAngle, firing, aimActive}` and events `switchWeapon(dir|index)`, `pause`. On touch: left half joystick = move (dynamic origin), right joystick = aim + auto-fire while deflected > 0.35; when right stick idle, aim auto-targets nearest enemy within 380 px (only for aiming the facing; does not fire). HUD scene renders the joysticks (HUD owns VirtualJoystick display, Controls reads them via shared object in registry `controls`).
- Depth constants in `constants.js`: `DEPTH = {GROUND:0, DECAL:2, SHADOW:3, ENTITY_BASE:10, CANOPY:5000, PARTICLES_TOP:6000, FOG:8000, VIGNETTE:8900, LIGHTMAP:9000}`.

## 8. Platforms

- Web build: `npm run build` → `dist/` (vite `base: './'`).
- Electron: `electron/main.cjs` loads `dist/index.html`, 1440×900 window, min 960×600, fullscreen toggle via preload `window.opgNative.setFullscreen(bool)` / `isFullscreen()`. electron-builder targets: mac `dmg`+`dir` (arm64 + x64 optional), win `nsis`/`zip`, linux `AppImage`. Scripts: `npm run electron:dev`, `npm run dist:mac`, `dist:win`, `dist:linux`.
- Capacitor 8: appId `com.opg.opus55`, appName `OPG`, webDir `dist`. iOS: landscape only (Info.plist `UISupportedInterfaceOrientations` = LandscapeLeft/Right, iPad too), status bar hidden, `UIRequiresFullScreen`. Android: `screenOrientation="sensorLandscape"`, fullscreen immersive. Scripts: `npm run cap:sync`, `npm run ios:sim`.
- Audio on iOS: Phaser unlocks WebAudio on first touch; Menu requires tap anyway.

## 9. Quality bar / definition of done

- 60 fps on Mac with 150 enemies; iOS simulator playable.
- Full loop: Boot → Menu (Start/Settings) → Game → Victory at 5:00 or GameOver on death → back to menu / retry.
- All features in the prompt present: shovel/handgun/shotgun, crates & particles, zombies & skeletons rising, procedural 4×4-screen map with trees/shrubs/buildings/rocks/boulders/stream, torches, player light, flashlight cone, dawn lighting, parallax fog, HUD, SFX + music, settings (sfx/music/fullscreen), touch twin-stick, landscape lock.

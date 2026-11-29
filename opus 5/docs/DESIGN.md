# OPG — Design & Build Plan

**OPG** is a top-down night-survival horde shooter. You are alone in a mountain village
when the dead climb out of the ground. Survive **5 minutes** and the sun comes up.

Built with **Phaser 3.90** + **Vite** + **TypeScript**. All art, SFX and music are
generated procedurally by scripts in `tools/` — nothing is downloaded or borrowed.

---

## 1. Targets

| Platform | Shell | Notes |
|---|---|---|
| macOS | Electron 45 | `npm run electron`, `npm run dist:mac` |
| Windows | Electron 45 | `npm run dist:win` |
| Linux | Electron 45 | `npm run dist:linux` |
| iOS | hand-rolled `WKWebView` Xcode project (`platforms/ios`) | landscape-only, no CocoaPods needed |
| Android | hand-rolled `WebView` Gradle project (`platforms/android`) | landscape-only |

Native shells are deliberately dependency-free (no Capacitor/Cordova) so the project
builds on a bare machine: each is a single full-screen web view that loads the Vite
`dist/` bundle from the app bundle over a local file/asset scheme.

## 2. Presentation

- **Design resolution 1440x900.** Height is always 900 logical px; width is derived from
  the device aspect ratio and clamped to `1200..2000`, so phones in landscape fill the
  screen with no letterbox bars while the vertical playfield stays identical for everyone.
- `pixelArt: true`, `roundPixels: true`, camera zoom `1.0`, 32 px tiles.
- Landscape lock on mobile (manifest + native shell + CSS rotate-prompt fallback).

## 3. World

- **160 x 100 tiles = 5120 x 3200 px ≈ 3.5 x 3.5 screens.** Procedurally generated each run.
- Generation pipeline (`src/world/MapGen.ts`), seeded, deterministic:
  1. Value-noise elevation + moisture → biome per tile (grass / dirt / rocky / snow at high
     elevation). Snow caps the north/high band to sell "mountain village".
  2. A **stream** is carved as a meandering spline from the north edge to the south-east,
     2-4 tiles wide, with mud banks and two **bridges** so the map is always traversable.
  3. **Village**: 6-10 buildings (cabins, barn, shed, church, well) placed on flattened
     plots with collision footprints, linked by a **dirt path network** (A* between plots).
  4. Scatter pass: pine/dead trees, shrubs, rocks, boulders, stumps, fences, haystacks,
     gravestones, carts — Poisson-disc sampled, never on paths/plots/water.
  5. **Crates** (~70), **torches** (~34, dense near village and along paths), and a
     guaranteed loadout spread: 3 handgun crates, 2 shotgun crates, 1 flashlight crate.
  6. A flood-fill reachability check from the player spawn; anything unreachable is cleared.
- Rendering: base tilemap layer + transition/decal layer (16-frame N/E/S/W edge sets for
  dirt-over-grass, snow-over-grass, path, and water edges) + animated water.
- Props are y-sorted sprites with arcade static bodies; tree canopies draw above the player.

## 4. Combat

| Weapon | Damage | Cadence | Notes |
|---|---|---|---|
| **Shovel** (default, infinite) | 55 | 0.42 s | 110° arc, 74 px reach, hits every enemy in arc, heavy knockback |
| **Handgun** | 18 | 0.11 s | fast, weak, 2.5° spread, 180 round cap |
| **Shotgun** | 16 x 8 pellets | 0.85 s | 26° cone, short range, devastating up close, 40 shell cap |

Running out of ammo auto-falls back to the shovel. `Q`/`Tab` or the HUD cycles weapons.

Enemies climb **out of the ground** (dirt-burst emerge animation, 0.9 s, invulnerable for
the first 0.45 s) in a ring 420-900 px from the player, never inside geometry or on-screen
centre. Three types: **zombie** (slow, tanky), **skeleton** (fast, fragile, from t=45 s),
**brute** (huge, from t=150 s). Spawn rate ramps 0.9/s → 6/s and the alive cap 60 → 160
across the 5 minutes, with a deliberate lull at t≈150 s before the second half.

## 5. Lighting & atmosphere

Lighting is a two-pass screen-space composite (`src/fx/Lighting.ts`):

1. **Darkness pass** — a screen-sized `RenderTexture` filled with the night colour at the
   current darkness alpha, then each light's radial falloff is `erase()`d out of it.
2. **Additive pass** — a second `RenderTexture` where the same lights are drawn in their
   own colour with `ADD` blending, giving warm torch pools and a cold moonlit cast.
3. A **colour-grade post pipeline** on the main camera lifts the whole frame from deep
   blue night → amber dawn → warm daylight.

Light sources: the player's small personal light, a **flashlight** pickup that cuts a long
wide cone (pre-rendered as a 32-frame rotation sheet so no runtime rotation of render
textures is needed), every torch (flickering), muzzle flashes, and explosions/impacts.

`DayCycle` drives darkness, ambient tint, fog density, the moon/sun and the music swap:
full night until t=225 s, then dawn breaks and darkness lifts to zero by t=300 s.

**Fog**: three parallaxing, seamlessly tiled `TileSprite` layers in the foreground at
different scroll factors, alphas and drift speeds, thinning out as dawn arrives.

## 6. Particles

Generated 6-16 px particle textures driven by Phaser emitters: muzzle smoke and sparks,
shell casings, bullet impact dust, blood spray + persistent ground splats, bone chips,
wood splinters on crate break, the dirt burst of an emerging corpse, torch embers,
footstep dust, and a sunrise bloom on victory.

## 7. UI

- **Main menu**: generated OPG wordmark, animated fog/ember backdrop, Start / Settings / Quit.
- **Settings**: SFX volume, music volume, fullscreen vs windowed (desktop only), persisted
  to `localStorage`.
- **HUD**: health bar with damage flash, weapon card + ammo counter, a night-to-dawn
  countdown arc with a moon that travels across it, kill counter, and low-health vignette.
- **Mobile**: twin virtual joysticks (left = move, right = aim/fire) plus swap-weapon and
  pause buttons; auto-detected and also forced by `?touch=1`.

## 8. Build order (agent fan-out)

The scaffold, shared config, contracts and asset manifest are authored first so every
module exists and type-checks before any parallel work starts. Then:

| Agent | Owns |
|---|---|
| A1 Art | `tools/gen_art.py` → every PNG in `public/assets/art` |
| A2 Audio | `tools/gen_audio.py` → every WAV/M4A/OGG in `public/assets/audio` |
| A3 World | `src/world/*` (MapGen, WorldRenderer, Props) |
| A4 Player | `src/entities/Player.ts`, `src/weapons/*`, `src/core/InputManager.ts`, `src/ui/VirtualJoystick.ts` |
| A5 Enemies | `src/entities/{Enemy,EnemyManager,Crate,Pickup,PickupManager}.ts` |
| A6 FX | `src/fx/*` (Lighting, Fog, DayCycle, Particles, ColorGrade pipeline) |
| A7 UI | `src/scenes/{Menu,Settings,Result}Scene.ts`, `src/ui/HUD.ts`, widgets |
| A8 Native | `platforms/*`, `tools/sync-native.mjs` |

Integration, playtest and platform verification are done by the lead afterwards.

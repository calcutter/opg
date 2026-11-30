# OPG — build plan (fable 5.1 attempt)

Top-down survival shooter in Phaser 3.90 + Vite. Survive 5 minutes of night in a
mountain village; zombies/skeletons rise from the ground; shovel / handgun /
shotgun; crates; torches; player light; flashlight pickup; dynamic lightmap that
turns night into dawn; parallax fog; HUD; main menu + settings; SFX + music all
generated offline by Python scripts. Shipped via Electron (mac/win/linux) and
Capacitor (iOS/Android).

## Layout

```
fable 5.1/
  index.html  vite.config.js  package.json
  src/
    main.js            Phaser.Game config, scene list, ?dev= loader
    config.js          THE CONTRACT: sizes, depths, tile ids, TEX/SFX/MUSIC manifests, tuning
    platform.js        isTouchDevice / isElectron / isCapacitor helpers
    scenes/            Boot, Preload, Menu, Settings, Game, Hud, GameOver
    systems/           Settings.js (persisted), AudioManager.js
    input/             InputManager.js (WASD+mouse, virtual joysticks)
    world/             MapGenerator.js (pure data), WorldBuilder.js (Phaser objects)
    entities/          Player, Enemy, Spawner, Crate, Pickup
    weapons/           WeaponSystem.js, Bullet.js
    fx/                Lighting.js, Fog.js, Particles.js
    ui/                Hud.js, widgets.js (buttons, sliders, 9-slice panel)
    dev/               <name>.js dev scenes, launched with ?dev=<name>
  tools/
    gen_env.py         tiles, props, buildings, torch, fog, lights, menu_bg, vignette
    gen_chars.py       player, enemies, weapons fx, pickups, particles, UI, logo, icons
    gen_audio.py       all SFX + two music tracks  (.ogg + .mp3)
  public/assets/textures/*.png   public/assets/audio/*.{ogg,mp3}
  electron/main.cjs preload.cjs    capacitor.config.json  ios/  android/
```

## Runtime architecture

* Virtual resolution 1440x900, `Scale.FIT`, centered. Arcade physics, no gravity.
* `GameScene` owns the world and all entities. `HudScene` runs in parallel on top
  (launched by GameScene) and owns HUD, joysticks, overlays, pause. The lightmap is
  a MULTIPLY-blended RenderTexture at depth `DEPTH.LIGHTMAP` inside GameScene so the
  HUD stays unlit.
* Communication: GameScene emits on `this.events`:
  `hud:hp (hp,max)`, `hud:weapon (key, ammo)`, `hud:time (elapsedMs, progress01)`,
  `hud:kills (n)`, `hud:flashlight (bool)`, `hud:message (text)`, `hud:damage` (flash),
  `game:over ({won, kills, elapsedMs})`.
* `InputManager(uiScene, worldCamera)` lives in HudScene; GameScene reads it via
  `this.scene.get('Hud').inputManager` (fields: `moveX, moveY, aimAngle, aimActive, firing, isTouch`).
* Lighting: `LightingSystem` holds light handles `{x,y,radius,color,intensity,flicker}`;
  per frame: fill RT with ambient (lerped `AMBIENT_KEYS` by progress), draw lights ADD,
  draw flashlight cone ADD. Fog: 2 TileSprites with scrollFactor > 1 (foreground parallax).
* Day/night: `progress = elapsed / NIGHT_MS`; win at 1.0.

## Agents (parallel, each owns only its files)

| agent | files |
|---|---|
| env-art | tools/gen_env.py → environment/light/fog/menu textures |
| char-art | tools/gen_chars.py → characters/weapons/pickups/particles/UI textures |
| audio | tools/gen_audio.py → audio files |
| world | src/world/*, src/dev/world.js |
| combat | src/entities/*, src/weapons/*, src/fx/Particles.js, src/dev/combat.js |
| light | src/fx/Lighting.js, src/fx/Fog.js, src/dev/light.js |
| ui | src/systems/*, src/input/*, src/ui/*, scenes Menu/Settings/Hud/GameOver, src/dev/ui.js |
| shells | electron/*, capacitor.config.json, ios/, android/, build scripts, icons |
| integrator (me) | src/scenes/GameScene.js, tuning, README, testing |

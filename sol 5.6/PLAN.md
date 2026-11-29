# OPG production plan

## Product target

- 1440×900 preferred landscape presentation, responsive down to phone landscape.
- One five-minute run through a procedurally arranged 4×4-screen mountain village.
- Desktop: keyboard/mouse and fullscreen setting. Mobile: dual virtual sticks and landscape lock.
- Browser/Vite core, Electron desktop packages, Capacitor iOS/Android projects.

## Vertical slice

1. Atmospheric title screen and persistent settings.
2. Seeded village generation: trails, stream and bridges, houses, grave plots, trees, shrubs, rocks, crates, torches.
3. Player movement, camera, collision and aim; shovel, handgun and shotgun.
4. Rising horde pressure, zombie/skeleton variants, ground emergence, damage, drops, scoring and five-minute dawn clock.
5. HUD, pause, result screen, particles, camera feedback, fog, dynamic darkness and flashlight pickup.
6. Procedural pixel-art textures and Web Audio music/SFX.
7. Build validation and platform shell generation.

## Acceptance checklist

- [x] Menu start/settings work with pointer, keyboard and touch.
- [x] A full run can end in victory or defeat and restart cleanly.
- [x] Map spans roughly 5760×3600 and changes each run.
- [x] Shovel is always available; handgun and shotgun are obtainable from crates.
- [x] Night visibly grades toward sunrise; torches, player light and flashlight affect visibility.
- [x] Enemy emergence, weapon impact, damage and crate break have visual/audio feedback.
- [x] Desktop and mobile control paths are both usable.
- [x] Production web build succeeds with no external runtime assets.
- [x] Electron macOS launch succeeds; Capacitor iOS project is generated and builds in Xcode when signing is available.

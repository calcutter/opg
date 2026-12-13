# OPG

Survive five minutes in Alder Pass, a mountain village where the dead rise after sundown. Break supply crates with your shovel to find weapons, ammunition, field dressings, and a flashlight. Follow the torchlight as you look for supplies and watch for disturbed ground.

## Play

```sh
npm ci
npm run dev
```

Open the URL that Vite prints. The game uses a 1440 × 900 virtual resolution. On phones, rotate to landscape. Once packaged as a native app, the game runs offline.

| Action | Desktop | Mobile |
| --- | --- | --- |
| Move | WASD or arrow keys | Left stick |
| Aim and attack | Aim with the mouse, hold primary click or Space to attack | Push the right stick to aim and attack |
| Select weapon | 1 for shovel, 2 for handgun, 3 for shotgun. Q or mouse wheel to cycle | Tap a weapon slot |
| Pause | Escape or the pause button | Pause button |

The shovel has unlimited swings. The handgun favors precision and a quick follow-up. Use the shotgun up close to land more pellets. The timer pauses with the game.

## Build

Run `npm run build` to produce the web build in `dist/`. See [platform build instructions](PLATFORMS.md) for macOS, Windows, Linux, iOS, and Android. The JavaScript project uses Phaser 3 and Vite following the [Phaser setup guide](https://phaser.io/oss/docs/phaser/getting-started/installation).

The game draws its artwork locally and synthesizes sound effects with Web Audio. The original score ships in `src/assets/alder-pass.mp3`. To regenerate it and the web icon, run `python3 tools/compose.py` with NumPy, Pillow, and FFmpeg installed.

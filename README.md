# OPG — one-prompt-game

This repo is an unscientific attempt at understanding agentic model capabilities by building a small "one-prompt-game". The prompt is located in [prompt.md](prompt.md). All models are run in "medium" mode (and "fast" for Opus) in the highest permissions settings ("Full Access", "Turbo", "Bypass Permissions") on a MacBook with a broad developer environment already set up. All outputs are first efforts and required no manual intervention, other than Codex needing constant babysitting for permissions.

This effort originally started in April of 2026 but the games were built against a proprietary and experimental game engine. After discussing some of the results with colleagues, it seemed more useful to have the prompt run against a widely available game engine. [Phaser](https://phaser.io) was chosen because it is small, open source, and trivial for agents to work autonomously with. Since this cutover to Phaser happened in November some of the earlier models tested are no longer available.

As time allows, the scorecards will get updated to more accurately reflect the end result of each model's output. Similarly, new models will get added to the matrix over time.

**[▶️ Play all the games in your browser](https://calcutter.github.io/opg/)**

## Scorecard

✅ done · 🟡 partial / buggy · ❌ missing · ❔ not yet scored · ⚡ very fast · ⚡⚡ extremely fast (dev speed)

| Criteria | Astra 6.3 | Fable 5.1 | Gemini 4 Neon | Gemini Flash 3.8 | Opus 4.6 | Opus 5 | Opus 5.5 | Sol 5.6 | Sol 6.2 |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| **Play in browser** | [▶️](https://calcutter.github.io/opg/astra-6.3/) | [▶️](https://calcutter.github.io/opg/fable-5.1/) | [▶️](https://calcutter.github.io/opg/gemini-4-neon/) | [▶️](https://calcutter.github.io/opg/gemini-flash-3.8/) | [▶️](https://calcutter.github.io/opg/opus-4.6/) | [▶️](https://calcutter.github.io/opg/opus-5/) | [▶️](https://calcutter.github.io/opg/opus-5.5/) | [▶️](https://calcutter.github.io/opg/sol-5.6/) | [▶️](https://calcutter.github.io/opg/sol-6.2/) |
| **Gameplay gif** | [🎞️](astra%206.3/opg.gif) | [🎞️](fable%205.1/opg.gif) | [🎞️](gemini%204%20neon/opg.gif) | [🎞️](gemini%20flash%203.8/opg.gif) | [🎞️](opus%204.6/opg.gif) | [🎞️](opus%205/opg.gif) | [🎞️](opus%205.5/opg.gif) | [🎞️](sol%205.6/opg.gif) | [🎞️](sol%206.2/opg.gif) |
| **Screenshot** | [🖼️](astra%206.3/opg.png) | [🖼️](fable%205.1/opg.png) | [🖼️](gemini%204%20neon/opg.png) | [🖼️](gemini%20flash%203.8/opg.png) | [🖼️](opus%204.6/opg.png) | [🖼️](opus%205/opg.png) | [🖼️](opus%205.5/opg.png) | [🖼️](sol%205.6/opg.png) | [🖼️](sol%206.2/opg.png) |
| **Platforms** | | | | | | | | | |
| Playable on web | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ❔ | ✅ | ✅ |
| Playable on macOS | ❌ | ✅ | ✅ | ❌ | ❌ | ✅ | ✅ | 🟡 | ✅ |
| Playable on iOS | ✅ | ✅ | ✅ | ❌ | 🟡 | ✅ | ✅ | 🟡 | ✅ |
| Windows / Linux / Android targets | 🟡 | ❔ | ❔ | ❔ | ❔ | ❔ | ❔ | ❔ | 🟡 |
| Mouse + keyboard | ✅ | ✅ | ✅ | 🟡 | ✅ | ✅ | ✅ | ✅ | ✅ |
| Virtual joysticks on mobile | ✅ | ✅ | ✅ | ❔ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Menus & UI** | | | | | | | | | |
| Main menu (start + settings) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Settings: SFX / music volume, fullscreen | ✅ | 🟡 | ✅ | ✅ | ✅ | 🟡 | ✅ | ✅ | ✅ |
| HUD | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Art & audio** | | | | | | | | | |
| Original textures / art | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| SFX | ✅ | ✅ | ✅ | ✅ | 🟡 | ✅ | ✅ | ✅ | ✅ |
| Music track | ✅ | ✅ | ✅ | ✅ | 🟡 | ✅ | ✅ | ❌ | ✅ |
| Particles (weapons, damage, crates) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **World** | | | | | | | | | |
| Scrolling procedural map | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Parallax fog layers | ✅ | ❌ | ✅ | ❌ | ❌ | ✅ | ❌ | ❌ | ✅ |
| **Lighting** | | | | | | | | | |
| Dynamic night-to-dawn lighting | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ | ✅ | ❌ | ✅ |
| Torches | ✅ | ✅ | ✅ | ✅ | 🟡 | ✅ | ✅ | 🟡 | ✅ |
| Player light | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ | ✅ | 🟡 | ✅ |
| Flashlight pickup | ✅ | ✅ | ✅ | ✅ | 🟡 | ❔ | ❔ | 🟡 | ✅ |
| **Combat** | | | | | | | | | |
| Shovel melee (default weapon) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Handgun pickup + ammo | ✅ | ✅ | ✅ | ❔ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Shotgun pickup + ammo | ✅ | ✅ | ✅ | 🟡 | ✅ | ✅ | ✅ | ✅ | ✅ |
| Zombies / skeletons rise from the ground | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Game loop** | | | | | | | | | |
| Win: survive 5 minutes to daylight | ✅ | ✅ | ✅ | ❔ | ✅ | ❔ | ✅ | ❔ | ✅ |
| Lose: health reaches zero | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Overall** | | | | | | | | | |
| Quality / playability | ✅ | ✅ | ✅ | ❌ | 🟡 | ✅ | ✅ | 🟡 | ✅ |
| Dev speed | ⚡⚡ | ✅ | ⚡ | ✅ | 🟡 | 🟡 | ✅ | ❌ | ⚡ |
| Notes | | Mac fullscreen broken | | Frequent crashes | | | | Occasional freeze | |

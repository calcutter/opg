# OPG — Top-Down Mountain Survival Shooter

**OPG** is an intense, atmospheric top-down survivor shooter built with Phaser 3, TypeScript, and Vite.

Trapped in an eerie mountain village after midnight, your goal is simple: **survive for 5 minutes until daylight breaks**. As the dark hours pass, hordes of zombies and skeletons claw their way out of the earth, scaling in ferocity until the final golden rays of sunrise banish the darkness.

---

## Key Features

- **Procedural Mountain Village Map (~3-4 screens wide and high):**
  - Atmospheric ground tilemap with cobblestone squares, dirt roads, and lush grass.
  - A winding mountain stream crossed by strategic wooden bridges.
  - Village cabins, barns, a stone chapel, tool sheds, stone walls, and fences.
  - Alpine pine forests, gnarled dead trees, mossy granite boulders, and haystacks.
  - Breakable wooden cargo crates and barrels containing valuable drops.

- **Dynamic Day/Night & Lighting Pipeline:**
  - **Dynamic 5-Minute Time Cycle:** Darkness gradually shifts over 300 seconds from midnight pitch-black (`0x050811`), to late-night indigo, to eerie twilight purples, to radiant golden sunrise light (`0xfff8ee`).
  - **Flickering Torches:** Warm amber braziers scattered across the village square, chapel entrance, and bridge approaches.
  - **Player Lantern & Flashlight:**
    - Player has an ambient survival light.
    - Discover the **Flashlight** in a wooden crate to cut a wide, 450-pixel volumetric cone through the darkness in your aim direction.
  - **Parallaxing Fog:** Dual-layer atmospheric fog drifting with gentle wind across the screen.

- **Weapons & Combat Arsenal:**
  - **Shovel (Default / Infinite):** Wide melee sweeping arc dealing 45 damage with heavy knockback. Smashes multiple foes and breaks crates with satisfying crunches.
  - **Handgun (Fast Fire):** High-speed semi-automatic 9mm handgun firing straight tracer rounds. Quick cooldown for agile kiting.
  - **Shotgun (Heavy Buckshot):** Devastating pump-action shotgun blasting 7 buckshot pellets across a 36-degree spread. Massive point-blank damage and high knockback.
  - **Breakable Crates & Pickups:** Crates can be shattered to reveal Handguns, Shotguns, Flashlights, Ammo crates (+25 9mm, +10 Shells), and First Aid Health Kits (+35 HP).

- **Undead Horde Mechanics:**
  - **Emergence:** Skeletons and zombies burst out of the soil with dirt fissure particles and rumbling sounds as you explore.
  - **Zombies:** Decaying undead villagers that shamble towards you in packs.
  - **Skeletons:** Fast, clattering fiends that pursue with erratic dashes.
  - **Brutes:** Massive mutated horrors appearing in late-night waves that absorb heavy fire and hit for high damage.
  - **Sunrise Cleansing:** When the 5:00 countdown reaches zero, dawn bells chime and all remaining undead dissolve in golden sunlight!

- **Audio & Visual Effects:**
  - Custom procedural sound effects for all actions: swinging, hits, gunshots, empty clicks, crate breaks, pickups, hurt grunts, enemy groans, bone rattles, and dawn bells.
  - Complete 24-second seamlessly loopable multi-track atmospheric horror survival soundtrack (`music_survivor`).
  - Particle systems for blood splatters, bone splinters, wood debris, muzzle flashes, gun smoke, sparks, and embers.

---

## Controls

### Desktop (Mouse & Keyboard)
- **Movement:** `W`, `A`, `S`, `D` or `Arrow Keys`
- **Aiming:** `Mouse Cursor` (interactive crosshair)
- **Attack / Shoot:** `Left Mouse Click` or `Spacebar`
- **Switch Weapons:** `1` (Shovel), `2` (Handgun), `3` (Shotgun) or `Q` / `E` or `Mouse Wheel`
- **Pause / Menu:** `ESC` or top-right `❚❚` button

### Mobile (Touch & Landscape)
- **Movement:** Left Virtual Joystick (bottom-left)
- **Aim & Attack:** Right Virtual Joystick (drag to aim & fire)
- **Switch Weapons:** Dedicated `SWAP` touch button on bottom-right

---

## Target Platforms (5-Platform Support)

1. **Mac:**
   - Run directly in modern web browser or standalone wrapper:
     ```bash
     ./platforms/macos/run-mac.sh
     ```
2. **iOS:**
   - Tested and verified on iOS Simulator (iPhone 16 Pro, landscape orientation).
   - Swift / SwiftUI WKWebView project located in `platforms/ios/`.
   - Also fully playable directly in iOS Safari via `http://localhost:3000`.
3. **Windows:**
   - Run with batch launcher:
     ```bat
     platforms\windows\run-windows.bat
     ```
4. **Android:**
   - Android configuration with landscape orientation lock in `platforms/android/AndroidManifest.xml`.
5. **Linux:**
   - Run with shell launcher:
     ```bash
     ./platforms/linux/run-linux.sh
     ```

---

## Development & Building

- **Install dependencies:**
  ```bash
  npm install
  ```
- **Start development server:**
  ```bash
  npm run dev
  ```
- **Build production bundle:**
  ```bash
  npm run build
  ```
- **Preview production build:**
  ```bash
  npm run preview
  ```

---

## Game Menus
- **Main Menu:** Start Game, Settings, Personal Best Survival Time, Controls Guide.
- **Settings Scene:** SFX Volume slider, Music Volume slider, Desktop Fullscreen/Windowed toggle, Touch Joystick Mode (Auto/Always On/Off).
- **Pause Scene:** Resume, Settings, Restart, Main Menu.
- **Victory Scene:** Reached 05:00 sunrise, dawn chime, kill summary, Play Again.
- **Game Over Scene:** Overrun in the dark, time survived, kills, Retry.

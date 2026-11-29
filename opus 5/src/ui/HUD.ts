import Phaser from 'phaser';
import type { HudScene } from '../scenes/HudScene';

/**
 * The in-game HUD, drawn in its own scene so it never scales or shakes with the world.
 *
 * OWNER: agent A7. Must include:
 *  - Health: a chunky segmented bar bottom-left with a heart icon, a white damage flash
 *    and a lagging "ghost" bar that drains behind the real one.
 *  - Weapon card bottom-right: icon + name + ammo ("INF" for the shovel), dimmed when a
 *    weapon is not owned, highlighted on swap. Show all three slots so the player knows
 *    what they have.
 *  - Night clock top-centre: a horizontal arc / bar from dusk to dawn with a moon token
 *    travelling along it, the remaining time as MM:SS, and a visible dawn marker.
 *  - Kill counter + score top-left with a skull icon.
 *  - Transient messages (EV.HUD_MESSAGE) centred above the HUD, fading out.
 *  - A red vignette + heartbeat loop when health is under 30%.
 *  - A flashlight indicator once acquired.
 *  - Optional FPS readout when SettingsStore.showFps.
 *  Everything is built from the generated 'icons' sheet, the 'panel' 9-slice and the
 *  'fs'/'fb' RetroFonts, and must lay out correctly for canvas widths 1200..2000.
 */
export class HUD {
  private scene: HudScene;

  constructor(scene: HudScene) { this.scene = scene; }

  create(): void { void this.scene; void Phaser; }
  layout(_w: number, _h: number): void { /* IMPLEMENT (A7) */ }
  setHealth(_hp: number, _max: number): void { /* IMPLEMENT (A7) */ }
  setWeapon(_id: string): void { /* IMPLEMENT (A7) */ }
  setAmmo(_id: string, _ammo: number, _max: number): void { /* IMPLEMENT (A7) */ }
  setOwned(_id: string, _owned: boolean): void { /* IMPLEMENT (A7) */ }
  setTime(_elapsed: number, _remaining: number, _progress: number): void { /* IMPLEMENT (A7) */ }
  setKills(_kills: number, _score: number): void { /* IMPLEMENT (A7) */ }
  setFlashlight(_has: boolean, _on: boolean): void { /* IMPLEMENT (A7) */ }
  message(_text: string, _durationMs?: number, _color?: number): void { /* IMPLEMENT (A7) */ }
  flashDamage(): void { /* IMPLEMENT (A7) */ }
  update(_time: number, _dt: number): void { /* IMPLEMENT (A7) */ }
  destroy(): void { /* IMPLEMENT (A7) */ }
}

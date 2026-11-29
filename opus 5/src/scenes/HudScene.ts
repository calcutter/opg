import Phaser from 'phaser';
import { HUD } from '../ui/HUD';
import { EV } from '../core/Events';
import type { GameScene } from './GameScene';
import type { WeaponId } from '../config';

/**
 * Hosts the HUD in its own scene so it is immune to camera shake, zoom and the world
 * lighting. All it does is forward GameScene events into HUD method calls — the HUD
 * itself (owned by agent A7) never listens to game events directly.
 */
export class HudScene extends Phaser.Scene {
  hud!: HUD;
  private game_!: GameScene;

  constructor() { super({ key: 'HudScene', active: false }); }

  create(): void {
    this.hud = new HUD(this);
    this.hud.create();
    this.game_ = this.scene.get('GameScene') as GameScene;
    const ev = this.game_.events;

    ev.on(EV.PLAYER_DAMAGED, (hp: number, max: number) => {
      this.hud.setHealth(hp, max);
      this.hud.flashDamage();
    });
    ev.on(EV.PLAYER_HEALED, (hp: number, max: number) => this.hud.setHealth(hp, max));
    ev.on(EV.WEAPON_CHANGED, (id: WeaponId) => this.hud.setWeapon(id));
    ev.on(EV.WEAPON_ACQUIRED, (id: WeaponId) => this.hud.setOwned(id, true));
    ev.on(EV.AMMO_CHANGED, (id: WeaponId, ammo: number, max: number) =>
      this.hud.setAmmo(id, ammo, max));
    ev.on(EV.TIME_TICK, (elapsed: number, remaining: number, progress: number) =>
      this.hud.setTime(elapsed, remaining, progress));
    ev.on(EV.ENEMY_KILLED, () =>
      this.hud.setKills(this.game_.stats.kills, this.game_.stats.score));
    ev.on(EV.FLASHLIGHT_ACQUIRED, () => this.hud.setFlashlight(true, true));
    ev.on(EV.FLASHLIGHT_TOGGLED, (on: boolean) => this.hud.setFlashlight(true, on));
    ev.on(EV.HUD_MESSAGE, (text: string, dur?: number, color?: number) =>
      this.hud.message(text, dur, color));

    this.scale.on('resize', this.onResize, this);
    this.hud.setHealth(this.game_.player?.hp ?? 100, this.game_.player?.maxHp ?? 100);
    this.hud.setKills(0, 0);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off('resize', this.onResize, this);
      ev.off(EV.PLAYER_DAMAGED);
      ev.off(EV.PLAYER_HEALED);
      ev.off(EV.WEAPON_CHANGED);
      ev.off(EV.WEAPON_ACQUIRED);
      ev.off(EV.AMMO_CHANGED);
      ev.off(EV.TIME_TICK);
      ev.off(EV.ENEMY_KILLED);
      ev.off(EV.FLASHLIGHT_ACQUIRED);
      ev.off(EV.FLASHLIGHT_TOGGLED);
      ev.off(EV.HUD_MESSAGE);
      this.hud.destroy();
    });
  }

  private onResize(size: Phaser.Structs.Size): void {
    this.hud.layout(size.width, size.height);
  }

  override update(time: number, delta: number): void {
    this.hud.update(time, Math.min(delta, 50) / 1000);
  }
}

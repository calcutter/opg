import Phaser from 'phaser';
import { CRATE, PICKUP, DEPTH, WEAPONS } from '../config';
import type { WeaponId } from '../config';
import type { LightHandle, LootKind } from '../core/types';
import { EV } from '../core/Events';
import { audio } from '../core/AudioBus';
import { frameOf } from '../core/Assets';
import { clamp, damp } from '../core/MathUtil';
import type { GameScene } from '../scenes/GameScene';

/**
 * Phaser destroys a scene's Groups as part of its own shutdown, and the order of that
 * versus the SHUTDOWN event is not guaranteed. Clearing an already-destroyed Group throws
 * (`children` is undefined), which previously took the whole game down on the way to the
 * results screen. Only clear a Group that is still intact.
 */
function clearGroup(g?: { children?: unknown; clear?: (a: boolean, b: boolean) => unknown } | null): void {
  if (g && g.children && typeof g.clear === 'function') g.clear(true, true);
}

interface PickupEntry {
  sprite: Phaser.Physics.Arcade.Sprite;
  kind: LootKind;
  baseX: number;
  baseY: number;
  light: LightHandle | null;
  phase: number;
  taken: boolean;
}

const GLOW: Record<string, number> = {
  handgun: 0xffd9a0,
  shotgun: 0xffb060,
  flashlight: 0xfff3c8,
  ammo_light: 0xc8dcff,
  ammo_shell: 0xffc070,
  health: 0xff6a72,
};

const LABEL: Record<string, string> = {
  handgun: 'HANDGUN',
  shotgun: 'SHOTGUN',
  flashlight: 'FLASHLIGHT',
  ammo_light: 'PISTOL AMMO',
  ammo_shell: 'SHELLS',
  health: 'MEDKIT',
};

/**
 * Supply crates and the pickups they drop.
 *
 * OWNER: agent A5. Responsibilities:
 *  - Build a crate sprite + static body for every MapData.crates entry (3-frame
 *    'crate' sheet: intact / cracked / broken), with CRATE.hp health.
 *  - `damageCrate` / `damageCratesInArc` so the shovel and bullets can smash them;
 *    play crate_hit, step the frame, then crate_break + ParticleFX.crateBreak and spawn
 *    the loot pickup. Emit EV.CRATE_HIT / EV.CRATE_BROKEN.
 *  - Pickups bob and glow (register a small light with Lighting), are collected on
 *    overlap within PICKUP.magnetRadius, and route to the right place:
 *      handgun/shotgun  -> weapons.giveWeapon(id) + ammoPerPickup
 *      ammo_light/shell -> weapons.addAmmo(id, n)
 *      health           -> player.heal(PICKUP.healthAmount)
 *      flashlight       -> player.giveFlashlight()
 *    Emit EV.PICKUP_TAKEN and a HUD message. 'nothing' spawns no pickup.
 */
export class PickupManager {
  private scene: GameScene;
  crates!: Phaser.Physics.Arcade.StaticGroup;
  pickups!: Phaser.Physics.Arcade.Group;
  cratesBroken = 0;

  private live: PickupEntry[] = [];

  constructor(scene: GameScene) { this.scene = scene; }

  create(): void {
    this.crates = this.scene.physics.add.staticGroup();
    this.pickups = this.scene.physics.add.group();

    const specs = this.scene.map?.crates ?? [];
    for (const c of specs) {
      const s = this.crates.create(c.x, c.y, 'crate', 0) as Phaser.Physics.Arcade.Sprite;
      s.setOrigin(0.5, 0.5);
      s.setDepth(DEPTH.ENTITY + c.y);
      s.setData('hp', CRATE.hp);
      s.setData('maxHp', CRATE.hp);
      s.setData('loot', c.loot);
      s.setData('broken', false);
      const body = s.body as Phaser.Physics.Arcade.StaticBody;
      body.setSize(26, 24);
      body.setOffset(3, 6);
      body.updateFromGameObject();
    }
  }

  // ------------------------------------------------------------------ crates

  /** Damage a specific crate. Returns true if it broke. */
  damageCrate(crate: Phaser.GameObjects.GameObject, damage: number): boolean {
    const s = crate as Phaser.Physics.Arcade.Sprite;
    if (!s || !s.active || s.getData('broken')) return false;

    const hp = (s.getData('hp') as number) - damage;
    s.setData('hp', hp);
    this.scene.events.emit(EV.CRATE_HIT, s.x, s.y);

    if (hp <= 0) { this.breakCrate(s); return true; }

    // Step the sheet: intact -> cracked -> broken as it takes punishment.
    const frac = hp / (s.getData('maxHp') as number);
    s.setFrame(frac > 0.62 ? 0 : frac > 0.28 ? 1 : 2);
    audio().playAt('crate_hit', s.x, s.y, { volume: 0.6 });
    return false;
  }

  private breakCrate(s: Phaser.Physics.Arcade.Sprite): void {
    s.setData('broken', true);
    const x = s.x;
    const y = s.y;
    const loot = (s.getData('loot') as LootKind) ?? 'nothing';

    audio().playAt('crate_break', x, y, { volume: 0.85 });
    this.scene.fx?.crateBreak(x, y);
    this.scene.events.emit(EV.CRATE_BROKEN, x, y);
    this.cratesBroken++;

    this.crates.remove(s, false, false);
    const body = s.body as Phaser.Physics.Arcade.StaticBody | null;
    if (body) body.enable = false;
    s.setFrame(2);
    s.setDepth(DEPTH.GROUND_DECAL + 2);
    this.scene.tweens.add({
      targets: s, alpha: 0, duration: 420, delay: 90,
      onComplete: () => s.destroy(),
    });

    this.spawnPickup(loot, x, y);
  }

  /** Damage every crate in a circle/arc — mirrors EnemyManager.damageArea. */
  damageCratesInArc(
    x: number, y: number, radius: number, damage: number,
    arcDir?: number, arcHalf?: number,
  ): number {
    let hits = 0;
    const children = this.crates.getChildren().slice();
    for (const c of children) {
      const s = c as Phaser.Physics.Arcade.Sprite;
      if (!s.active || s.getData('broken')) continue;
      const dx = s.x - x;
      const dy = s.y - y;
      const r = radius + 15;
      if (dx * dx + dy * dy > r * r) continue;
      if (arcDir !== undefined && arcHalf !== undefined) {
        const d = Phaser.Math.Angle.Wrap(Math.atan2(dy, dx) - arcDir);
        if (Math.abs(d) > arcHalf) continue;
      }
      this.damageCrate(s, damage);
      hits++;
    }
    return hits;
  }

  // ----------------------------------------------------------------- pickups

  /** Drop a specific pickup into the world (also used by enemy death drops). */
  spawnPickup(kind: string, x: number, y: number): void {
    if (!kind || kind === 'nothing') return;
    const frame = frameOf('pickup', kind);

    let px = x;
    let py = y;
    if (this.scene.world && !this.scene.world.isOpenAt(px, py)) {
      for (let i = 0; i < 8; i++) {
        const a = Math.random() * Math.PI * 2;
        const tx = x + Math.cos(a) * 26;
        const ty = y + Math.sin(a) * 26;
        if (this.scene.world.isOpenAt(tx, ty)) { px = tx; py = ty; break; }
      }
    }

    const s = this.pickups.create(px, py, 'pickup', frame) as Phaser.Physics.Arcade.Sprite;
    s.setOrigin(0.5, 0.5);
    s.setDepth(DEPTH.ENTITY + py);
    const body = s.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    body.setSize(18, 18);
    body.enable = false; // collection is a distance test, not an overlap collider

    const color = GLOW[kind] ?? 0xffffff;
    const light = this.scene.lighting
      ? this.scene.lighting.addLight(px, py, PICKUP.glowRadius, color, 0.75, 0.05)
      : null;

    this.live.push({
      sprite: s, kind: kind as LootKind, baseX: px, baseY: py,
      light, phase: Math.random() * Math.PI * 2, taken: false,
    });

    // A little pop so a fresh drop is noticeable even in the dark.
    s.setScale(0.4);
    this.scene.tweens.add({ targets: s, scale: 1, duration: 260, ease: 'Back.easeOut' });
  }

  private collect(p: PickupEntry): void {
    if (p.taken) return;
    p.taken = true;

    const { kind } = p;
    const x = p.sprite.x;
    const y = p.sprite.y;
    const weapons = this.scene.weapons;
    const player = this.scene.player;

    switch (kind) {
      case 'handgun':
      case 'shotgun': {
        const id = kind as WeaponId;
        weapons?.giveWeapon(id);
        weapons?.addAmmo(id, WEAPONS[id].ammoPerPickup ?? 0);
        audio().play('pickup_weapon', { volume: 0.9 });
        break;
      }
      case 'ammo_light':
        weapons?.addAmmo('handgun', WEAPONS.handgun.ammoPerPickup ?? 0);
        audio().play('pickup_ammo', { volume: 0.8 });
        break;
      case 'ammo_shell':
        weapons?.addAmmo('shotgun', WEAPONS.shotgun.ammoPerPickup ?? 0);
        audio().play('pickup_ammo', { volume: 0.8 });
        break;
      case 'health':
        player?.heal(PICKUP.healthAmount);
        audio().play('pickup_health', { volume: 0.9 });
        break;
      case 'flashlight':
        player?.giveFlashlight();
        audio().play('pickup_weapon', { volume: 0.9 });
        break;
      default:
        break;
    }

    const color = GLOW[kind] ?? 0xffffff;
    this.scene.fx?.pickupPop(x, y, color);
    this.scene.events.emit(EV.PICKUP_TAKEN, kind, x, y);
    this.scene.events.emit(EV.HUD_MESSAGE, LABEL[kind] ?? 'SUPPLIES', 1400, color);
    this.scene.events.emit(EV.LIGHT_PULSE, x, y, 150, color, 320, 0.8);

    this.remove(p, true);
  }

  private remove(p: PickupEntry, animate: boolean): void {
    if (p.light && this.scene.lighting) this.scene.lighting.removeLight(p.light);
    p.light = null;
    const i = this.live.indexOf(p);
    if (i >= 0) this.live.splice(i, 1);
    this.pickups.remove(p.sprite, false, false);
    if (animate) {
      this.scene.tweens.add({
        targets: p.sprite, y: p.sprite.y - 18, alpha: 0, scale: 1.5, duration: 220,
        onComplete: () => p.sprite.destroy(),
      });
    } else {
      p.sprite.destroy();
    }
  }

  // ------------------------------------------------------------------ update

  update(time: number, dt: number): void {
    const player = this.scene.player;
    const magnet = PICKUP.magnetRadius;
    const pullRadius = magnet * 2.8;

    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i];
      const s = p.sprite;
      if (!s.active) { this.live.splice(i, 1); continue; }

      const bob = Math.sin(time * PICKUP.bobSpeed + p.phase) * PICKUP.bobAmplitude;

      if (player?.alive) {
        const dx = player.x - p.baseX;
        const dy = player.y - p.baseY;
        const d = Math.hypot(dx, dy);
        if (d < pullRadius) {
          // Drift towards him once he is close — far nicer than a hard overlap test.
          const pull = clamp(1 - d / pullRadius, 0, 1);
          const rate = 2 + pull * 12;
          p.baseX = damp(p.baseX, player.x, rate, dt);
          p.baseY = damp(p.baseY, player.y, rate, dt);
        }
        if (d <= magnet * 0.42) { this.collect(p); continue; }
      }

      s.setPosition(p.baseX, p.baseY + bob);
      s.setDepth(DEPTH.ENTITY + p.baseY);
      if (p.light) { p.light.x = p.baseX; p.light.y = p.baseY; }
    }
  }

  destroy(): void {
    for (let i = this.live.length - 1; i >= 0; i--) this.remove(this.live[i], false);
    this.live = [];
    clearGroup(this.pickups);
    clearGroup(this.crates);
  }
}

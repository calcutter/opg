import Phaser from 'phaser';
import type { WeaponId } from '../config';
import { WEAPONS } from '../config';
import type { GameScene } from '../scenes/GameScene';

export interface WeaponSlot {
  id: WeaponId;
  owned: boolean;
  ammo: number;
}

/**
 * Owns the player's arsenal: which weapons are held, ammo counts, the held-weapon sprite
 * that orbits the player, firing cadence, the shovel's arc melee, gun spread and recoil,
 * muzzle flash, muzzle light pulses and screen shake.
 *
 * OWNER: agent A4. Notes:
 *  - The shovel is always owned and has infinite ammo. Running a gun dry auto-swaps back
 *    to the shovel and plays dry_fire.
 *  - A shovel swing calls BOTH `enemies.damageArea(...)` and
 *    `pickups.damageCratesInArc(...)` with the arc from WEAPONS.shovel, plays the 'slash'
 *    animation sprite oriented along the aim angle, and shakes the screen a little.
 *  - Guns spawn `pellets` projectiles with `spreadDeg` jitter through Projectiles.fire,
 *    emit a muzzle flash sprite at the barrel (muzzleOffset rotated by the aim angle),
 *    a Lighting.pulse in the weapon's lightColor, a shell casing, and recoil (push the
 *    player back slightly + kick the held sprite).
 *  - Emit EV.WEAPON_FIRED / EV.AMMO_CHANGED / EV.WEAPON_CHANGED / EV.DRY_FIRE / EV.SHAKE.
 */
export class WeaponManager {
  private scene: GameScene;
  slots: Record<WeaponId, WeaponSlot> = {
    shovel: { id: 'shovel', owned: true, ammo: -1 },
    handgun: { id: 'handgun', owned: false, ammo: 0 },
    shotgun: { id: 'shotgun', owned: false, ammo: 0 },
  };
  currentId: WeaponId = 'shovel';
  shotsFired = 0;

  constructor(scene: GameScene) { this.scene = scene; }

  create(): void { void this.scene; }

  get current(): WeaponSlot { return this.slots[this.currentId]; }
  get def() { return WEAPONS[this.currentId]; }
  get ammo(): number { return this.current.ammo; }

  /** Cycle to the next/previous owned weapon. */
  cycle(_dir: number): void { /* IMPLEMENT (A4) */ }
  select(_id: WeaponId): void { /* IMPLEMENT (A4) */ }
  /** Grant a weapon (from a crate), auto-equipping it the first time. */
  giveWeapon(_id: WeaponId): void { /* IMPLEMENT (A4) */ }
  /** Add ammo, clamped to the weapon's ammoMax. Returns the amount actually added. */
  addAmmo(_id: WeaponId, _amount: number): number { return 0; }
  /** True if the current weapon can fire right now. */
  get canFire(): boolean { return false; }

  update(_time: number, _dt: number): void { void Phaser; }

  destroy(): void { /* IMPLEMENT (A4) */ }
}

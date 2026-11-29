import Phaser from 'phaser';
import type { GameScene } from '../scenes/GameScene';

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

  constructor(scene: GameScene) { this.scene = scene; }

  create(): void {
    this.crates = this.scene.physics.add.staticGroup();
    this.pickups = this.scene.physics.add.group();
  }

  /** Damage a specific crate. Returns true if it broke. */
  damageCrate(_crate: Phaser.GameObjects.GameObject, _damage: number): boolean { return false; }

  /** Damage every crate in a circle/arc — mirrors EnemyManager.damageArea. */
  damageCratesInArc(
    _x: number, _y: number, _radius: number, _damage: number,
    _arcDir?: number, _arcHalf?: number,
  ): number { return 0; }

  /** Drop a specific pickup into the world (also used by enemy death drops). */
  spawnPickup(_kind: string, _x: number, _y: number): void { /* IMPLEMENT (A5) */ }

  update(_time: number, _dt: number): void { void this.scene; }

  destroy(): void { /* IMPLEMENT (A5) */ }
}

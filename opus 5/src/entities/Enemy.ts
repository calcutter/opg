import Phaser from 'phaser';
import type { EnemyDef, EnemyType } from '../config';
import type { GameScene } from '../scenes/GameScene';

export type EnemyState = 'emerging' | 'chasing' | 'attacking' | 'dying' | 'dead';

/**
 * A single undead. Pooled — `spawn()` resets it and `kill()` returns it to the pool, so
 * nothing is ever allocated mid-horde.
 *
 * OWNER: agent A5. Behaviour:
 *  - `emerging`: play `<type>-emerge`, no movement, invulnerable for the first
 *    `emergeInvulnFrac` of `emergeTime`, dirt-burst particles on spawn.
 *  - `chasing`: steer towards the player with a little flow/separation so the horde
 *    spreads instead of forming a single-file line; rotate the sprite to face travel.
 *  - `attacking`: within `reach`, play the attack frame and damage the player on
 *    `attackCooldown`.
 *  - `dying`: die frame, fade + sink, blood/bone particles, then return to the pool.
 */
export class Enemy extends Phaser.Physics.Arcade.Sprite {
  declare body: Phaser.Physics.Arcade.Body;
  declare scene: GameScene;

  def!: EnemyDef;
  kind: EnemyType = 'zombie';
  hp = 0;
  aiState: EnemyState = 'dead';
  speed = 0;

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, y, 'zombie', 0);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setActive(false).setVisible(false);
    this.body.enable = false;
  }

  /** Bring this pooled enemy to life at a position. */
  spawn(_x: number, _y: number, _def: EnemyDef): void { /* IMPLEMENT (A5) */ }
  /** Apply damage. Returns true if this hit killed it. */
  hurt(_amount: number, _knockback: number, _fromX: number, _fromY: number): boolean { return false; }
  /** Instant removal without loot or particles (used by the sunrise wipe). */
  vaporise(): void { /* IMPLEMENT (A5) */ }
  /** Per-frame AI. */
  tick(_dt: number): void { /* IMPLEMENT (A5) */ }

  get isAlive(): boolean { return this.aiState !== 'dead' && this.aiState !== 'dying'; }
  get isVulnerable(): boolean { return this.aiState === 'chasing' || this.aiState === 'attacking'; }
}

import Phaser from 'phaser';
import type { SurfaceKind } from '../core/types';
import type { GameScene } from '../scenes/GameScene';

/**
 * Every particle effect in the game, behind a plain method API so no other system has to
 * know anything about emitters.
 *
 * OWNER: agent A6. Build pooled `scene.add.particles(...)` emitters in create() (one per
 * texture, `emitting: false`), then use `emitParticleAt` / short bursts in the methods
 * below. Keep the total live particle count sane — this runs on phones with 150 enemies
 * on screen. Depth: DEPTH.FX for most things, DEPTH.FX_ABOVE for sparks and glows,
 * DEPTH.GROUND_DECAL for persistent splats.
 */
export class ParticleFX {
  private scene: GameScene;

  constructor(scene: GameScene) { this.scene = scene; }

  create(): void { void this.scene; }

  /** Small directional blood spray from a hit. */
  bloodHit(_x: number, _y: number, _angle: number): void { /* IMPLEMENT (A6) */ }
  /** Big gory burst for a kill, plus a persistent ground splat decal. */
  bloodBig(_x: number, _y: number): void { /* IMPLEMENT (A6) */ }
  /** Bone chips for skeletons. */
  boneHit(_x: number, _y: number, _angle: number): void { /* IMPLEMENT (A6) */ }
  /** Bullet hitting the world — dust/splinters/sparks depending on surface. */
  bulletImpact(_x: number, _y: number, _angle: number, _surface: SurfaceKind): void { /* IMPLEMENT (A6) */ }
  /** Muzzle smoke + sparks. `scale` is 1 for a pistol, ~2 for a shotgun. */
  muzzle(_x: number, _y: number, _angle: number, _scale: number): void { /* IMPLEMENT (A6) */ }
  /** A brass casing that arcs out and settles on the ground. */
  shellCasing(_x: number, _y: number, _angle: number): void { /* IMPLEMENT (A6) */ }
  /** Crate exploding into splinters. */
  crateBreak(_x: number, _y: number): void { /* IMPLEMENT (A6) */ }
  /** Soil erupting as an enemy claws out of the ground, plus a ground_crack decal. */
  dirtBurst(_x: number, _y: number): void { /* IMPLEMENT (A6) */ }
  /** Small puff under the player's feet while walking. */
  footDust(_x: number, _y: number): void { /* IMPLEMENT (A6) */ }
  /** The bright steel streak that follows a shovel swing. */
  slashTrail(_x: number, _y: number, _angle: number): void { /* IMPLEMENT (A6) */ }
  /** Continuous ember stream from a torch. Called once per torch at world build time. */
  torchEmbers(_x: number, _y: number): void { /* IMPLEMENT (A6) */ }
  /** Green sparkle when health is restored. */
  healPop(_x: number, _y: number): void { /* IMPLEMENT (A6) */ }
  /** Flash when a pickup is collected. */
  pickupPop(_x: number, _y: number, _color: number): void { /* IMPLEMENT (A6) */ }
  /** Big warm bloom across the screen when the sun comes up. */
  sunriseBloom(): void { /* IMPLEMENT (A6) */ }
  /** Stamp a persistent decal on the ground layer. */
  groundDecal(_key: string, _x: number, _y: number, _angle: number, _alpha: number): void { /* IMPLEMENT (A6) */ }
  /** Dust kicked up by a brute's footfall. */
  heavyStep(_x: number, _y: number): void { /* IMPLEMENT (A6) */ }

  update(_time: number, _dt: number): void { void Phaser; }

  destroy(): void { /* IMPLEMENT (A6) */ }
}

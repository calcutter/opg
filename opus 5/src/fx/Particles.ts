import Phaser from 'phaser';
import { DEPTH, TORCH, WORLD_W, WORLD_H } from '../config';
import type { SurfaceKind } from '../core/types';
import { clamp } from '../core/MathUtil';
import type { GameScene } from '../scenes/GameScene';

/**
 * Every particle effect in the game, behind a plain method API so no other system has to
 * know anything about emitters.
 *
 * Design notes:
 *  - One pooled, non-emitting `ParticleEmitter` per texture is built in `create()`; the
 *    methods below retune it (angle / speed / tint / lifespan) and fire a burst with
 *    `emitParticleAt`. Nothing is allocated per effect.
 *  - Every emitter has a hard `maxAliveParticles` cap, and a global quality multiplier
 *    derived from the measured frame rate halves or quarters burst sizes when the horde
 *    gets big. 150 enemies dying at once must not be able to stall the frame.
 *  - Persistent marks (blood splats, the cracked earth an enemy claws out of) are stamped
 *    into a single world-sized RenderTexture at DEPTH.GROUND_DECAL, never kept as live
 *    game objects. The texture is half world resolution so it stays inside the texture
 *    limits of a phone GPU.
 */

/** Decal texture resolution relative to the world. Dropped further on weak GPUs. */
const DECAL_SCALE_DEFAULT = 0.5;
/** Most decals stamped in a single frame; the rest of that frame's are dropped. */
const DECAL_QUEUE_MAX = 24;

interface DecalReq {
  key: string;
  frame: number | undefined;
  x: number; y: number; angle: number; alpha: number; jitter: number;
}

type Emitter = Phaser.GameObjects.Particles.ParticleEmitter;

const FIRE_TINTS = [0xfff3c4, 0xffb13b, 0xe0631a];

export class ParticleFX {
  private scene: GameScene;

  private blood!: Emitter;
  private bone!: Emitter;
  private wood!: Emitter;
  private dirt!: Emitter;
  private smoke!: Emitter;
  private dust!: Emitter;
  private spark!: Emitter;
  private casing!: Emitter;
  private glow!: Emitter;
  private streak!: Emitter;
  private fineDust!: Emitter;
  private ember!: Emitter;
  private all: Emitter[] = [];

  private decalRT: Phaser.GameObjects.RenderTexture | null = null;
  private decalScale = DECAL_SCALE_DEFAULT;
  private decalQueue: DecalReq[] = [];

  /** Torch positions registered at world build time; embers are emitted only on screen. */
  private torches: { x: number; y: number; acc: number }[] = [];

  /** 1 = full fidelity, 0.5 / 0.25 when the frame rate sags. */
  private quality = 1;
  private fps = 60;
  private bloom: Phaser.GameObjects.Image | null = null;
  /** Suppresses the same effect being fired twice in a frame from two call paths. */
  private recent = new Map<string, number>();
  private now = 0;

  constructor(scene: GameScene) { this.scene = scene; }

  create(): void {
    const s = this.scene;

    this.buildDecalLayer();

    this.blood = this.mk('p_blood', DEPTH.FX, {
      lifespan: { min: 240, max: 480 },
      speed: { min: 70, max: 240 },
      scale: { start: 0.95, end: 0.15 },
      alpha: { start: 1, end: 0.35 },
      gravityY: 240,
      rotate: { min: 0, max: 360 },
      maxAliveParticles: 220,
    });

    this.bone = this.mk('p_bone', DEPTH.FX, {
      lifespan: { min: 320, max: 620 },
      speed: { min: 80, max: 230 },
      scale: { start: 1, end: 0.5 },
      alpha: { start: 1, end: 0.1 },
      gravityY: 380,
      rotate: { start: 0, end: 360 },
      maxAliveParticles: 140,
    });

    this.wood = this.mk('p_wood', DEPTH.FX, {
      lifespan: { min: 380, max: 780 },
      speed: { min: 90, max: 300 },
      scale: { start: 1.05, end: 0.45 },
      alpha: { start: 1, end: 0.15 },
      gravityY: 420,
      rotate: { start: 0, end: 540 },
      maxAliveParticles: 160,
    });

    this.dirt = this.mk('p_dirt', DEPTH.FX, {
      lifespan: { min: 320, max: 700 },
      speed: { min: 60, max: 230 },
      scale: { start: 1.1, end: 0.3 },
      alpha: { start: 1, end: 0.2 },
      gravityY: 460,
      rotate: { min: 0, max: 360 },
      maxAliveParticles: 220,
    });

    this.smoke = this.mk('p_smoke', DEPTH.FX, {
      lifespan: { min: 420, max: 900 },
      speed: { min: 12, max: 70 },
      scale: { start: 0.35, end: 1.5 },
      alpha: { start: 0.42, end: 0 },
      maxAliveParticles: 70,
    });

    this.dust = this.mk('p_dust', DEPTH.FX, {
      lifespan: { min: 260, max: 620 },
      speed: { min: 8, max: 60 },
      scale: { start: 0.45, end: 1.25 },
      alpha: { start: 0.46, end: 0 },
      maxAliveParticles: 140,
    });

    this.spark = this.mk('p_spark', DEPTH.FX_ABOVE, {
      lifespan: { min: 110, max: 320 },
      speed: { min: 150, max: 460 },
      scale: { start: 0.85, end: 0 },
      alpha: { start: 1, end: 0.4 },
      gravityY: 300,
      blendMode: Phaser.BlendModes.ADD,
      maxAliveParticles: 200,
    });

    this.casing = this.mk('p_casing', DEPTH.FX, {
      lifespan: { min: 620, max: 820 },
      speed: { min: 110, max: 190 },
      scale: { start: 1, end: 0.9 },
      alpha: { start: 1, end: 0 },
      gravityY: 620,
      rotate: { start: 0, end: 720 },
      maxAliveParticles: 48,
    });

    this.glow = this.mk('p_glow', DEPTH.FX_ABOVE, {
      lifespan: { min: 170, max: 420 },
      speed: { min: 20, max: 140 },
      scale: { start: 1.4, end: 0 },
      alpha: { start: 0.9, end: 0 },
      blendMode: Phaser.BlendModes.ADD,
      maxAliveParticles: 90,
    });

    // A stretched additive smear, for the shovel's steel streak.
    this.streak = this.mk('p_glow', DEPTH.FX_ABOVE, {
      lifespan: { min: 120, max: 220 },
      speed: { min: 120, max: 300 },
      scaleX: { start: 2.2, end: 0.2 },
      scaleY: { start: 0.5, end: 0.1 },
      alpha: { start: 0.95, end: 0 },
      blendMode: Phaser.BlendModes.ADD,
      maxAliveParticles: 40,
    });

    // A smaller, shorter-lived dust puff for footfalls.
    this.fineDust = this.mk('p_dust', DEPTH.FX, {
      lifespan: { min: 220, max: 420 },
      speed: { min: 6, max: 38 },
      scale: { start: 0.22, end: 0.68 },
      alpha: { start: 0.34, end: 0 },
      maxAliveParticles: 70,
    });

    this.ember = this.mk('ember', DEPTH.FX_ABOVE, {
      lifespan: { min: 900, max: 1800 },
      speedX: { min: -16, max: 16 },
      speedY: { min: -58, max: -18 },
      accelerationY: -8,
      scale: { start: 1.1, end: 0 },
      alpha: { start: 1, end: 0 },
      blendMode: Phaser.BlendModes.ADD,
      maxAliveParticles: 180,
    });

    // DEBUG: ?fxdemo=1 fires one of every effect around the player spawn, on a loop,
    // so the whole particle set can be eyeballed without playing the game.
    if (new URLSearchParams(location.search).get('fxdemo') === '1') {
      s.time.addEvent({ delay: 420, loop: true, callback: () => this.demo() });
    }
  }

  /** Debug sampler — see the ?fxdemo hook in create(). */
  private demo(): void {
    const p = this.scene.player;
    if (!p) return;
    const r = (n: number): number => (Math.random() - 0.5) * n;
    const a = (): number => Math.random() * Math.PI * 2;
    const x = p.x + r(640), y = p.y + r(380);
    const pick = Math.floor(Math.random() * 13);
    const surfaces: SurfaceKind[] = ['grass', 'dirt', 'stone', 'wood', 'water', 'snow'];
    switch (pick) {
      case 0: this.bloodHit(x, y, a()); break;
      case 1: this.bloodBig(x, y); break;
      case 2: this.boneHit(x, y, a()); break;
      case 3: this.bulletImpact(x, y, a(), surfaces[Math.floor(Math.random() * 6)]); break;
      case 4: this.muzzle(x, y, a(), 1 + Math.random()); break;
      case 5: this.shellCasing(x, y, a()); break;
      case 6: this.crateBreak(x, y); break;
      case 7: this.dirtBurst(x, y); break;
      case 8: this.footDust(x, y); break;
      case 9: this.slashTrail(x, y, a()); break;
      case 10: this.healPop(x, y); break;
      case 11: this.pickupPop(x, y, 0xffb13b); break;
      default: this.heavyStep(x, y); break;
    }
  }

  private mk(
    key: string, depth: number,
    cfg: Phaser.Types.GameObjects.Particles.ParticleEmitterConfig,
  ): Emitter {
    const e = this.scene.add.particles(0, 0, key, { emitting: false, ...cfg });
    e.setDepth(depth);
    this.all.push(e);
    return e;
  }

  private buildDecalLayer(): void {
    const game = this.scene.game;
    let scale = DECAL_SCALE_DEFAULT;
    if (game.renderer.type === Phaser.WEBGL) {
      const max = (game.renderer as Phaser.Renderer.WebGL.WebGLRenderer).getMaxTextureSize();
      while (scale > 0.125 && (WORLD_W * scale > max || WORLD_H * scale > max)) scale *= 0.5;
    }
    this.decalScale = scale;
    this.decalRT = this.scene.add
      .renderTexture(0, 0, Math.ceil(WORLD_W * scale), Math.ceil(WORLD_H * scale))
      .setOrigin(0, 0)
      .setScrollFactor(1)
      .setScale(1 / scale)
      .setDepth(DEPTH.GROUND_DECAL);
  }

  /** True the first time a tag is seen in the last `ms`; stops double-firing. */
  private fresh(tag: string, ms = 45): boolean {
    const last = this.recent.get(tag);
    if (last !== undefined && this.now - last < ms) return false;
    this.recent.set(tag, this.now);
    return true;
  }

  /** Burst count scaled by the current quality level, always at least 1. */
  private n(count: number): number {
    return Math.max(1, Math.round(count * this.quality));
  }

  private burst(
    e: Emitter, x: number, y: number, count: number,
    angleDeg: number | null, spreadDeg: number,
    speedMin: number, speedMax: number, tint?: number | number[],
  ): void {
    if (angleDeg === null) e.setEmitterAngle({ min: 0, max: 360 });
    else e.setEmitterAngle({ min: angleDeg - spreadDeg, max: angleDeg + spreadDeg });
    e.setParticleSpeed(speedMin, speedMax);
    if (tint !== undefined) e.setParticleTint(tint as number);
    e.emitParticleAt(x, y, this.n(count));
  }

  // --------------------------------------------------------------------------- blood

  /** Small directional blood spray from a hit. */
  bloodHit(x: number, y: number, angle: number): void {
    const deg = Phaser.Math.RadToDeg(angle);
    this.burst(this.blood, x, y, 7, deg, 30, 90, 260, 0x8e1b24);
    if (Math.random() < 0.22) this.groundDecal('blood_splat', x, y + 6, Math.random() * 360, 0.4);
  }

  /** Big gory burst for a kill, plus a persistent ground splat decal. */
  bloodBig(x: number, y: number): void {
    if (!this.fresh(`bb${(x | 0)},${(y | 0)}`)) return;
    this.burst(this.blood, x, y, 16, null, 0, 50, 330, 0x8e1b24);
    this.burst(this.dust, x, y + 4, 3, null, 0, 10, 50, 0x5a0f16);
    this.groundDecal('blood_splat', x, y + 7, Math.random() * 360, 0.72);
    if (Math.random() < 0.5) {
      this.groundDecal('blood_splat', x + (Math.random() - 0.5) * 30,
        y + 10 + (Math.random() - 0.5) * 14, Math.random() * 360, 0.4);
    }
  }

  /** Bone chips for skeletons. */
  boneHit(x: number, y: number, angle: number): void {
    const deg = Phaser.Math.RadToDeg(angle);
    this.burst(this.bone, x, y, 6, deg, 42, 100, 260, 0xc6bfa9);
    this.burst(this.dust, x, y, 2, null, 0, 10, 45, 0xc6bfa9);
  }

  // -------------------------------------------------------------------------- impacts

  /** Bullet hitting the world — dust/splinters/sparks depending on surface. */
  bulletImpact(x: number, y: number, angle: number, surface: SurfaceKind): void {
    // Spray back toward the shooter.
    const deg = Phaser.Math.RadToDeg(angle) + 180;
    switch (surface) {
      case 'stone':
        this.burst(this.spark, x, y, 5, deg, 48, 170, 420, 0xfff3c4);
        this.burst(this.dust, x, y, 3, deg, 60, 20, 80, 0x7a8192);
        break;
      case 'wood':
        this.burst(this.wood, x, y, 5, deg, 50, 110, 280, 0x8a6442);
        this.burst(this.dust, x, y, 2, deg, 60, 15, 60, 0x5e4430);
        break;
      case 'water':
        this.burst(this.dust, x, y, 5, deg, 70, 30, 120, 0x9fd0dd);
        this.burst(this.spark, x, y, 2, deg, 40, 90, 200, 0x9fd0dd);
        break;
      case 'snow':
        this.burst(this.dust, x, y, 6, deg, 65, 25, 110, 0xeef4f8);
        break;
      case 'dirt':
        this.burst(this.dirt, x, y, 4, deg, 55, 70, 190, 0x6b5338);
        this.burst(this.dust, x, y, 2, deg, 60, 15, 60, 0x8a6c47);
        break;
      default: // grass
        this.burst(this.dirt, x, y, 3, deg, 55, 60, 170, 0x4a3a2a);
        this.burst(this.dust, x, y, 3, deg, 60, 15, 65, 0x4d7a42);
        break;
    }
  }

  /** Muzzle smoke + sparks. `scale` is 1 for a pistol, ~2 for a shotgun. */
  muzzle(x: number, y: number, angle: number, scale: number): void {
    const deg = Phaser.Math.RadToDeg(angle);
    const k = clamp(scale, 0.5, 3);
    this.burst(this.spark, x, y, Math.round(4 * k), deg, 16, 240, 560 * k, 0xfff3c4);
    this.burst(this.smoke, x, y, Math.round(2 * k), deg, 26, 40, 130 * k, 0xb9bec8);
    this.burst(this.glow, x, y, Math.round(k), deg, 6, 10, 40, 0xffd9a0);
  }

  /** A brass casing that arcs out and settles on the ground. */
  shellCasing(x: number, y: number, angle: number): void {
    // Thrown out sideways and slightly back, like a real ejection port.
    const deg = Phaser.Math.RadToDeg(angle) + (Math.random() < 0.5 ? 108 : -108);
    this.burst(this.casing, x, y, 1, deg, 14, 110, 190, 0xffffff);
  }

  /** Crate exploding into splinters. */
  crateBreak(x: number, y: number): void {
    if (!this.fresh(`cb${(x | 0)},${(y | 0)}`, 120)) return;
    this.burst(this.wood, x, y, 15, null, 0, 90, 330, 0x8a6442);
    this.burst(this.dust, x, y, 5, null, 0, 20, 90, 0x8a6c47);
    this.burst(this.spark, x, y, 3, null, 0, 60, 180, 0xa87f55);
  }

  /** Soil erupting as an enemy claws out of the ground, plus a ground_crack decal. */
  dirtBurst(x: number, y: number): void {
    // This one fires constantly, so it is deliberately the cheapest punchy burst there is.
    this.burst(this.dirt, x, y, 8, 270, 60, 90, 250, 0x6b5338);
    this.burst(this.dust, x, y + 2, 3, 270, 70, 25, 80, 0x4a3a2a);
    this.groundDecal('ground_crack', x, y + 4, Math.random() * 360, 0.62);
  }

  /** Small puff under the player's feet while walking. */
  footDust(x: number, y: number): void {
    this.burst(this.fineDust, x, y, 2, 270, 70, 8, 34, 0x9a9080);
  }

  /** Dust kicked up by a brute's footfall. */
  heavyStep(x: number, y: number): void {
    this.burst(this.dust, x, y, 5, null, 0, 20, 85, 0x8a6c47);
    this.burst(this.dirt, x, y, 2, 270, 70, 40, 110, 0x4a3a2a);
  }

  /** The bright steel streak that follows a shovel swing. */
  slashTrail(x: number, y: number, angle: number): void {
    const deg = Phaser.Math.RadToDeg(angle);
    // Sparks thrown along the arc, plus a quick additive smear at the blade.
    this.burst(this.spark, x, y, 7, deg, 34, 280, 540, 0xc3ccd4);
    this.burst(this.streak, x, y, 3, deg, 12, 140, 320, 0xdfe6f2);
  }

  // --------------------------------------------------------------------------- ambient

  /** Continuous ember stream from a torch. Called once per torch at world build time. */
  torchEmbers(x: number, y: number): void {
    this.torches.push({ x, y, acc: Math.random() });
  }

  /** Green sparkle when health is restored. */
  healPop(x: number, y: number): void {
    this.burst(this.glow, x, y, 8, 270, 55, 40, 150, 0x5fd37a);
    this.burst(this.spark, x, y, 5, 270, 50, 60, 190, 0xbdf5cc);
  }

  /** Flash when a pickup is collected. */
  pickupPop(x: number, y: number, color: number): void {
    this.burst(this.glow, x, y, 7, null, 0, 60, 180, color);
    this.burst(this.spark, x, y, 4, null, 0, 90, 230, color);
  }

  /** Big warm bloom across the screen when the sun comes up. */
  sunriseBloom(): void {
    if (this.bloom) return;
    const cam = this.scene.cameras.main;
    this.bloom = this.scene.add.image(cam.width * 0.5, cam.height * 0.42, 'light_soft')
      .setScrollFactor(0)
      .setDepth(DEPTH.SCREEN_FX)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(0xffd79a)
      .setAlpha(0)
      .setScale((Math.max(cam.width, cam.height) * 2.6) / 128);

    this.scene.tweens.add({
      targets: this.bloom,
      alpha: { from: 0, to: 0.62 },
      duration: 1400,
      ease: 'Sine.easeOut',
      yoyo: true,
      hold: 900,
      onComplete: () => { this.bloom?.setAlpha(0.16); },
    });

    // Warm motes lifting off the ground around the player.
    const p = this.scene.player;
    if (p) {
      this.ember.setParticleTint(0xffe2a8);
      for (let i = 0; i < this.n(26); i++) {
        this.ember.emitParticleAt(
          p.x + (Math.random() - 0.5) * cam.width,
          p.y + (Math.random() - 0.5) * cam.height,
          1,
        );
      }
    }
  }

  /**
   * Stamp a persistent decal on the ground layer.
   *
   * Queued rather than stamped immediately: every un-batched stamp on the decal texture
   * costs a full capture + blit of a multi-megapixel render target, and corpses claw out
   * of the ground continuously. The queue is flushed once per frame in a single batch.
   */
  groundDecal(key: string, x: number, y: number, angle: number, alpha: number): void {
    if (!this.decalRT) return;
    if (this.decalQueue.length >= DECAL_QUEUE_MAX) return;
    if (!this.scene.textures.exists(key)) return;
    const frameCount = this.scene.textures.get(key).frameTotal - 1;
    this.decalQueue.push({
      key,
      frame: frameCount > 1 ? Math.floor(Math.random() * frameCount) : undefined,
      x, y, angle,
      alpha: clamp(alpha, 0, 1),
      jitter: 0.85 + Math.random() * 0.4,
    });
  }

  private flushDecals(): void {
    const rt = this.decalRT;
    if (!rt || !this.decalQueue.length) return;
    const s = this.decalScale;
    rt.beginDraw();
    for (let i = 0; i < this.decalQueue.length; i++) {
      const d = this.decalQueue[i];
      rt.stamp(d.key, d.frame, d.x * s, d.y * s, {
        alpha: d.alpha,
        angle: d.angle,
        scale: s * d.jitter,
        skipBatch: true,
      });
    }
    rt.endDraw();
    this.decalQueue.length = 0;
  }

  // ---------------------------------------------------------------------------- frame

  update(_time: number, dt: number): void {
    this.now += dt * 1000;

    // Adaptive quality: smooth the frame rate, then step the burst multiplier. Give the
    // run a couple of seconds to settle first — the first frames after a scene start are
    // always slow and must not latch the game into low fidelity.
    if (this.now > 2000) {
      this.fps += (this.scene.game.loop.actualFps - this.fps) * Math.min(1, dt * 1.2);
      this.quality = this.fps < 26 ? 0.4 : this.fps < 42 ? 0.7 : 1;
    }

    // Torch embers, for on-screen torches only.
    if (this.torches.length) {
      const cam = this.scene.cameras.main;
      const l = cam.scrollX - 60, r = cam.scrollX + cam.width + 60;
      const tp = cam.scrollY - 60, b = cam.scrollY + cam.height + 60;
      const rate = TORCH.emberRate * this.quality * dt;
      this.ember.setEmitterAngle({ min: 250, max: 290 });
      this.ember.setParticleSpeed(10, 30);
      for (let i = 0; i < this.torches.length; i++) {
        const t = this.torches[i];
        if (t.x < l || t.x > r || t.y < tp || t.y > b) continue;
        t.acc += rate;
        while (t.acc >= 1) {
          t.acc -= 1;
          this.ember.setParticleTint(FIRE_TINTS[(Math.random() * 3) | 0]);
          this.ember.emitParticleAt(
            t.x + (Math.random() - 0.5) * 7,
            t.y + (Math.random() - 0.5) * 6,
            1,
          );
        }
      }
    }

    this.flushDecals();

    if (this.recent.size > 128) this.recent.clear();
  }

  destroy(): void {
    this.all.forEach((e) => e.destroy());
    this.all = [];
    this.decalRT?.destroy();
    this.decalRT = null;
    this.bloom?.destroy();
    this.bloom = null;
    this.torches = [];
    this.recent.clear();
  }
}

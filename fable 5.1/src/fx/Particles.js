import Phaser from 'phaser';
import { DEPTH } from '../config.js';

const RAD2DEG = 180 / Math.PI;
const rnd = Phaser.Math.FloatBetween;
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

const BLOOD_TINTS = [0x7a0a0a, 0x9c1414, 0x5c0606, 0xb01c1c, 0x8a1010, 0x6e0b12];
const BRUTE_TINTS = [0x5a0a1a, 0x7a1222, 0x4a0812, 0x8c1a2a];
const BONE_TINTS = [0xf2ead8, 0xe6dcc4, 0xd8ccb0, 0xfff8e8];
const CHIP_TINTS = [0x8a5a2a, 0x6e4620, 0xa87438, 0x5a3818, 0xc08a48];
const DIRT_TINTS = [0x4a3420, 0x3a2818, 0x5c4228, 0x2e2014, 0x6a4e30];
const SPARK_TINTS = [0xffffff, 0xffe8b0, 0xffc060, 0xff9030, 0xffd080];
const SMOKE_TINTS = [0x888888, 0x9a9a9a, 0x707070, 0xa0a0a0];
const FLASH_TINTS = [0xffffff, 0xfff0c0, 0xffd890];
const HEAL_TINTS = [0x60ff80, 0xa0ffb0, 0xffffff, 0x40e070];
const SPARKLE_TINTS = [0xffffff, 0xffe080, 0xffc040, 0xfff8d0];

/**
 * FX - a handful of long-lived particle emitters (Phaser 3.60+ API) that are
 * triggered with explode(). Direction-aware emitters read `this._dir`/`this._spread`
 * (degrees) and `this._spMin`/`this._spMax` at emit time via EmitterOp callbacks,
 * so one emitter serves every direction without per-call re-configuration.
 */
export default class FX {
  constructor(scene) {
    this.scene = scene;
    this._dir = 0;        // degrees
    this._spread = 180;   // +/- degrees
    this._spMin = 50;
    this._spMax = 200;
    this._tints = BLOOD_TINTS;
    this._scaleMin = 0.6;
    this._scaleMax = 1.0;
    this.em = {};

    const self = this;
    const dirAngle = { onEmit: () => self._dir + rnd(-self._spread, self._spread) };
    const dirSpeed = { onEmit: () => rnd(self._spMin, self._spMax) };
    const tintPick = { onEmit: () => pick(self._tints) };
    const spinRotate = { onEmit: () => rnd(0, 360), onUpdate: (p, k, t, v) => v + 7 };
    const velRotate = { onEmit: () => 0, onUpdate: (p) => Math.atan2(p.velocityY, p.velocityX) * RAD2DEG };
    const scaleStart = { onEmit: () => rnd(self._scaleMin, self._scaleMax), onUpdate: (p, k, t, v) => v * (1 - t * 0.02) };

    const mk = (tex, cfg) => {
      const e = scene.add.particles(0, 0, tex, { emitting: false, ...cfg });
      e.setDepth(DEPTH.PARTICLE);
      return e;
    };

    // generic directional debris: blood, chips, dirt, bone (texture swapped per call via setTexture)
    this.em.blood = mk('p_blood', {
      angle: dirAngle, speed: dirSpeed, lifespan: { min: 220, max: 520 },
      scale: scaleStart, alpha: { start: 1, end: 0, ease: 'Quad.easeIn' },
      tint: tintPick, rotate: spinRotate, quantity: 1,
    });
    this.em.bones = mk('p_bone', {
      angle: dirAngle, speed: dirSpeed, lifespan: { min: 350, max: 700 },
      scale: scaleStart, alpha: { start: 1, end: 0, ease: 'Quad.easeIn' },
      tint: tintPick, rotate: spinRotate, quantity: 1,
    });
    this.em.chips = mk('p_chip', {
      angle: dirAngle, speed: dirSpeed, lifespan: { min: 300, max: 650 },
      scale: scaleStart, alpha: { start: 1, end: 0, ease: 'Expo.easeIn' },
      tint: tintPick, rotate: spinRotate, quantity: 1,
    });
    this.em.dirt = mk('p_dirt', {
      angle: dirAngle, speed: dirSpeed, lifespan: { min: 350, max: 750 },
      scale: scaleStart, alpha: { start: 1, end: 0, ease: 'Quad.easeIn' },
      tint: tintPick, rotate: spinRotate, quantity: 1,
    });
    this.em.squares = mk('p_square', {
      angle: dirAngle, speed: dirSpeed, lifespan: { min: 200, max: 450 },
      scale: scaleStart, alpha: { start: 1, end: 0 },
      tint: tintPick, rotate: spinRotate, quantity: 1,
    });
    this.em.shells = mk('p_shell', {
      angle: dirAngle, speed: dirSpeed, lifespan: { min: 450, max: 650 },
      scale: { start: 1.1, end: 0.9 }, alpha: { start: 1, end: 0, ease: 'Expo.easeIn' },
      rotate: spinRotate, tint: tintPick, quantity: 1,
    });
    // additive stuff
    this.em.sparks = mk('p_spark', {
      angle: dirAngle, speed: dirSpeed, lifespan: { min: 90, max: 260 },
      scale: { start: 1.2, end: 0.2 }, alpha: { start: 1, end: 0 },
      tint: tintPick, rotate: velRotate, blendMode: 'ADD', quantity: 1,
    });
    this.em.flash = mk('muzzle_flash', {
      lifespan: { min: 55, max: 85 }, speed: 0,
      scale: scaleStart, alpha: { start: 1, end: 0, ease: 'Quad.easeOut' },
      rotate: { onEmit: () => self._dir }, tint: tintPick, blendMode: 'ADD', quantity: 1,
    });
    this.em.glow = mk('p_soft', {
      angle: dirAngle, speed: dirSpeed, lifespan: { min: 80, max: 160 },
      scale: scaleStart, alpha: { start: 0.9, end: 0, ease: 'Quad.easeOut' },
      tint: tintPick, blendMode: 'ADD', quantity: 1,
    });
    this.em.softSlow = mk('p_soft', {
      angle: dirAngle, speed: dirSpeed, lifespan: { min: 500, max: 900 },
      scale: scaleStart, alpha: { start: 0.8, end: 0, ease: 'Sine.easeIn' },
      tint: tintPick, blendMode: 'ADD', quantity: 1,
    });
    this.em.smoke = mk('p_smoke', {
      angle: dirAngle, speed: dirSpeed, lifespan: { min: 700, max: 1200 },
      scale: { onEmit: () => rnd(self._scaleMin, self._scaleMax), onUpdate: (p, k, t, v) => v + 0.012 },
      alpha: { start: 0.45, end: 0, ease: 'Sine.easeIn' },
      tint: tintPick, rotate: spinRotate, quantity: 1,
    });
    this.em.dust = mk('p_smoke', {
      angle: dirAngle, speed: dirSpeed, lifespan: { min: 300, max: 500 },
      scale: { start: 0.25, end: 0.6 }, alpha: { start: 0.22, end: 0 },
      tint: tintPick, quantity: 1,
    });
  }

  _set(dirDeg, spread, spMin, spMax, tints, sMin, sMax) {
    this._dir = dirDeg; this._spread = spread; this._spMin = spMin; this._spMax = spMax;
    this._tints = tints; this._scaleMin = sMin; this._scaleMax = sMax;
  }

  /** Gun flash at the muzzle. big = shotgun. */
  muzzleFlash(x, y, angle, big = false) {
    const deg = angle * RAD2DEG;
    this._set(deg, 0, 0, 0, FLASH_TINTS, big ? 1.5 : 0.85, big ? 2.1 : 1.25);
    this.em.flash.explode(1, x, y);
    this._set(deg, 10, 20, 60, [0xffc060, 0xffa040], big ? 2.4 : 1.4, big ? 3.2 : 1.9);
    this.em.glow.explode(1, x, y);
    this._set(deg, big ? 18 : 9, 320, big ? 700 : 520, SPARK_TINTS, 0, 0);
    this.em.sparks.explode(big ? 9 : 4, x, y);
    if (big) {
      this._set(deg, 20, 60, 160, SMOKE_TINTS, 0.5, 0.8);
      this.em.smoke.explode(3, x, y);
    }
  }

  /** Ejected casing, flies perpendicular-ish to the aim. */
  shell(x, y, angle, shotgun = false) {
    const deg = angle * RAD2DEG + 90 + rnd(-25, 25);
    this._set(deg, 0, 110, 210, shotgun ? [0xc83a2a, 0xb83020] : [0xd8b050, 0xe0c060, 0xc0a040], 0, 0);
    this.em.shells.explode(1, x, y);
  }

  /** Blood spray along fromAngle. */
  blood(x, y, angle, count = 6, brute = false) {
    const deg = angle * RAD2DEG;
    this._set(deg, 38, 60, 280, brute ? BRUTE_TINTS : BLOOD_TINTS, 0.5, 1.15);
    this.em.blood.explode(count, x, y);
    this._set(deg, 55, 20, 120, brute ? BRUTE_TINTS : BLOOD_TINTS, 0.4, 0.9);
    this.em.squares.explode(Math.ceil(count / 2), x, y);
  }

  /** Bone fragments, all directions. */
  bone(x, y, count = 5, angle = 0) {
    const deg = angle * RAD2DEG;
    this._set(deg, 70, 70, 260, BONE_TINTS, 0.6, 1.1);
    this.em.bones.explode(count, x, y);
    this._set(deg, 180, 10, 40, [0xd8d0c0, 0xc8c0b0], 0.5, 0.9);
    this.em.dust.explode(2, x, y);
  }

  /** Enemy emerging from the ground. */
  dirtBurst(x, y) {
    this._set(-90, 75, 60, 220, DIRT_TINTS, 0.6, 1.3);
    this.em.dirt.explode(14, x, y);
    this._set(-90, 90, 10, 50, [0x3a2c1c, 0x4a3a28], 0.6, 1.0);
    this.em.dust.explode(4, x, y);
  }

  woodChips(x, y, count = 6, angle = 0) {
    const deg = angle * RAD2DEG;
    this._set(deg, count > 8 ? 180 : 60, 80, 280, CHIP_TINTS, 0.6, 1.2);
    this.em.chips.explode(count, x, y);
  }

  smokePuff(x, y, count = 5) {
    this._set(-90, 60, 15, 55, SMOKE_TINTS, 0.5, 0.9);
    this.em.smoke.explode(count, x, y);
  }

  smoke(x, y, count = 5) { this.smokePuff(x, y, count); }

  /** Bullet hitting a hard surface. */
  sparks(x, y, angle = 0) {
    const deg = angle * RAD2DEG + 180; // bounce back the way the bullet came
    this._set(deg, 55, 120, 380, SPARK_TINTS, 0, 0);
    this.em.sparks.explode(6, x, y);
    this._set(deg, 0, 0, 0, [0xffd090], 0.6, 0.9);
    this.em.glow.explode(1, x, y);
    this._set(deg, 60, 20, 60, [0xa0a0a0], 0.3, 0.5);
    this.em.dust.explode(1, x, y);
  }

  deathBurst(x, y, type = 'zombie') {
    if (type === 'skeleton') {
      this._set(0, 180, 90, 300, BONE_TINTS, 0.7, 1.2);
      this.em.bones.explode(14, x, y);
      this._set(0, 180, 20, 60, [0xe8e0d0, 0xd0c8b8], 0.6, 1.0);
      this.em.dust.explode(5, x, y);
      this._set(0, 180, 0, 20, [0xd8d8c8], 1.2, 1.6);
      this.em.softSlow.explode(1, x, y);
    } else {
      const brute = type === 'brute';
      const tints = brute ? BRUTE_TINTS : BLOOD_TINTS;
      this._set(0, 180, 60, brute ? 360 : 300, tints, 0.7, brute ? 1.6 : 1.3);
      this.em.blood.explode(brute ? 28 : 18, x, y);
      this._set(0, 180, 30, 160, tints, 0.5, 1.0);
      this.em.squares.explode(brute ? 14 : 8, x, y);
      this._set(0, 180, 10, 40, [0x402020, 0x301818], 0.4, 0.8);
      this.em.dust.explode(3, x, y);
    }
  }

  healGlow(x, y) {
    this._set(-90, 40, 30, 90, HEAL_TINTS, 0.6, 1.1);
    this.em.softSlow.explode(8, x, y);
    this._set(-90, 60, 60, 140, HEAL_TINTS, 0, 0);
    this.em.sparks.explode(5, x, y);
  }

  pickupSparkle(x, y) {
    this._set(-90, 180, 40, 160, SPARKLE_TINTS, 0, 0);
    this.em.sparks.explode(10, x, y);
    this._set(0, 180, 0, 20, [0xfff0c0], 1.4, 1.8);
    this.em.glow.explode(1, x, y);
  }

  footDust(x, y) {
    this._set(0, 180, 5, 20, [0x6a5a40, 0x8a7a60], 0.3, 0.5);
    this.em.dust.explode(1, x, y);
  }
}

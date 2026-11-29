import Phaser from 'phaser';
import { ASSET_KEYS, DEPTH } from '../config/constants';

const MAX_GROUND_DECALS = 48;

export class ParticleEffects {
  private readonly scene: Phaser.Scene;
  private readonly decals: Phaser.GameObjects.Image[] = [];

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  public emitMuzzleFlash(x: number, y: number, angle: number, isShotgun: boolean): void {
    const deg = Phaser.Math.RadToDeg(angle);
    const sparkCount = isShotgun ? 14 : 7;
    const spreadDeg = isShotgun ? 32 : 16;

    // Bright muzzle sparks
    this.burst(
      x,
      y,
      ASSET_KEYS.PARTICLE_SPARK,
      {
        speed: { min: isShotgun ? 160 : 120, max: isShotgun ? 380 : 260 },
        angle: { min: deg - spreadDeg, max: deg + spreadDeg },
        scale: { start: isShotgun ? 1.1 : 0.85, end: 0 },
        alpha: { start: 1, end: 0 },
        lifespan: { min: 70, max: isShotgun ? 180 : 130 },
        tint: isShotgun ? [0xfff3b0, 0xffb703, 0xfb8500] : [0xfff8d6, 0xffd166],
        blendMode: Phaser.BlendModes.ADD,
        emitting: false,
      },
      sparkCount,
      200
    );

    // Gunsmoke puff
    this.burst(
      x,
      y,
      ASSET_KEYS.PARTICLE_SOFT,
      {
        speed: { min: 25, max: isShotgun ? 95 : 65 },
        angle: { min: deg - 35, max: deg + 35 },
        scale: { start: isShotgun ? 0.55 : 0.38, end: isShotgun ? 1.35 : 0.9 },
        alpha: { start: isShotgun ? 0.42 : 0.3, end: 0 },
        lifespan: { min: 240, max: isShotgun ? 480 : 360 },
        tint: 0xcbd5e1,
        emitting: false,
      },
      isShotgun ? 7 : 4,
      520
    );

    // Ejecting brass shell casing sideways (right of gun barrel)
    const ejectDeg = deg + 90 + Phaser.Math.Between(-18, 18);
    this.burst(
      x - Math.cos(angle) * 8,
      y - Math.sin(angle) * 8,
      ASSET_KEYS.PARTICLE_CASING,
      {
        speed: { min: 75, max: 135 },
        angle: { min: ejectDeg - 12, max: ejectDeg + 12 },
        rotate: { min: 0, max: 360 },
        scale: { start: isShotgun ? 1.15 : 0.9, end: isShotgun ? 0.95 : 0.75 },
        alpha: { start: 1, end: 0 },
        lifespan: 420,
        tint: isShotgun ? 0xd64545 : 0xe9c46a,
        gravityY: 90,
        emitting: false,
      },
      1,
      460
    );
  }

  public emitShovelSwing(x: number, y: number, angle: number): void {
    const offsetDist = 28;
    const sx = x + Math.cos(angle) * offsetDist;
    const sy = y + Math.sin(angle) * offsetDist;

    const slash = this.scene.add.image(sx, sy, ASSET_KEYS.SHOVEL_SLASH);
    slash.setDepth(DEPTH.SLASH_FX);
    slash.setBlendMode(Phaser.BlendModes.ADD);
    slash.setRotation(angle - 0.65);
    slash.setScale(0.75, 0.75);
    slash.setAlpha(0.95);

    this.scene.tweens.add({
      targets: slash,
      rotation: angle + 0.72,
      scaleX: 1.18,
      scaleY: 1.12,
      alpha: 0,
      duration: 165,
      ease: 'Cubic.Out',
      onComplete: () => {
        slash.destroy();
      },
    });

    const deg = Phaser.Math.RadToDeg(angle);
    this.burst(
      sx,
      sy,
      ASSET_KEYS.PARTICLE_SPARK,
      {
        speed: { min: 65, max: 165 },
        angle: { min: deg - 55, max: deg + 55 },
        scale: { start: 0.7, end: 0 },
        alpha: { start: 0.9, end: 0 },
        lifespan: { min: 110, max: 210 },
        tint: [0xe2e8f0, 0xfef08a],
        blendMode: Phaser.BlendModes.ADD,
        emitting: false,
      },
      6,
      250
    );
  }

  public emitZombieHit(x: number, y: number, dirAngle: number): void {
    const deg = Phaser.Math.RadToDeg(dirAngle);
    this.burst(
      x,
      y,
      ASSET_KEYS.PARTICLE_BLOOD,
      {
        speed: { min: 65, max: 195 },
        angle: { min: deg - 38, max: deg + 38 },
        scale: { start: 0.95, end: 0.25 },
        alpha: { start: 0.95, end: 0 },
        lifespan: { min: 180, max: 360 },
        tint: [0x6b1420, 0x451a24, 0x3b4d2b],
        emitting: false,
      },
      8,
      400
    );
  }

  public emitZombieDeath(x: number, y: number): void {
    this.burst(
      x,
      y,
      ASSET_KEYS.PARTICLE_BLOOD,
      {
        speed: { min: 45, max: 210 },
        angle: { min: 0, max: 360 },
        scale: { start: 1.25, end: 0.3 },
        alpha: { start: 1, end: 0 },
        lifespan: { min: 260, max: 520 },
        tint: [0x6b1420, 0x4b121c, 0x384d2a],
        emitting: false,
      },
      18,
      560
    );

    this.addGroundDecal(x, y, ASSET_KEYS.PARTICLE_SOFT, 0x3d0d16, 0.38, Phaser.Math.FloatBetween(0.75, 1.25));
  }

  public emitSkeletonHit(x: number, y: number, dirAngle: number): void {
    const deg = Phaser.Math.RadToDeg(dirAngle);
    this.burst(
      x,
      y,
      ASSET_KEYS.PARTICLE_BONE,
      {
        speed: { min: 75, max: 210 },
        angle: { min: deg - 48, max: deg + 48 },
        rotate: { min: 0, max: 360 },
        scale: { start: 0.95, end: 0.35 },
        alpha: { start: 1, end: 0 },
        lifespan: { min: 220, max: 400 },
        tint: [0xf1ece1, 0xd9d2c5],
        emitting: false,
      },
      7,
      440
    );

    this.burst(
      x,
      y,
      ASSET_KEYS.PARTICLE_SOFT,
      {
        speed: { min: 20, max: 75 },
        angle: { min: 0, max: 360 },
        scale: { start: 0.4, end: 0.95 },
        alpha: { start: 0.35, end: 0 },
        lifespan: { min: 200, max: 340 },
        tint: 0xd6d3c9,
        emitting: false,
      },
      4,
      380
    );
  }

  public emitSkeletonDeath(x: number, y: number): void {
    this.burst(
      x,
      y,
      ASSET_KEYS.PARTICLE_BONE,
      {
        speed: { min: 55, max: 230 },
        angle: { min: 0, max: 360 },
        rotate: { min: 0, max: 360 },
        scale: { start: 1.15, end: 0.45 },
        alpha: { start: 1, end: 0 },
        lifespan: { min: 300, max: 580 },
        tint: [0xf5f0e6, 0xd8d0c0],
        emitting: false,
      },
      16,
      620
    );

    this.burst(
      x,
      y,
      ASSET_KEYS.PARTICLE_SOFT,
      {
        speed: { min: 20, max: 85 },
        angle: { min: 0, max: 360 },
        scale: { start: 0.5, end: 1.3 },
        alpha: { start: 0.4, end: 0 },
        lifespan: { min: 260, max: 460 },
        tint: 0xcbc6ba,
        emitting: false,
      },
      8,
      500
    );

    this.addGroundDecal(x, y, ASSET_KEYS.PARTICLE_BONE, 0xc7c0b0, 0.45, Phaser.Math.FloatBetween(0.8, 1.15));
  }

  public emitCrateHit(x: number, y: number): void {
    this.burst(
      x,
      y,
      ASSET_KEYS.PARTICLE_WOOD,
      {
        speed: { min: 55, max: 165 },
        angle: { min: 0, max: 360 },
        rotate: { min: 0, max: 360 },
        scale: { start: 0.95, end: 0.3 },
        alpha: { start: 1, end: 0 },
        lifespan: { min: 200, max: 380 },
        tint: [0xa47148, 0x8b5a2b, 0xc49a6c],
        emitting: false,
      },
      8,
      420
    );
  }

  public emitCrateBreak(x: number, y: number): void {
    this.burst(
      x,
      y,
      ASSET_KEYS.PARTICLE_WOOD,
      {
        speed: { min: 65, max: 230 },
        angle: { min: 0, max: 360 },
        rotate: { min: 0, max: 360 },
        scale: { start: 1.2, end: 0.35 },
        alpha: { start: 1, end: 0 },
        lifespan: { min: 280, max: 560 },
        tint: [0xa47148, 0x7f4f24, 0xc49a6c],
        emitting: false,
      },
      18,
      600
    );

    this.burst(
      x,
      y,
      ASSET_KEYS.PARTICLE_DIRT,
      {
        speed: { min: 30, max: 110 },
        angle: { min: 0, max: 360 },
        scale: { start: 0.85, end: 0.2 },
        alpha: { start: 0.75, end: 0 },
        lifespan: { min: 240, max: 460 },
        tint: [0x6f5843, 0x5c4632],
        emitting: false,
      },
      10,
      500
    );
  }

  public emitGroundEmerge(x: number, y: number): void {
    this.burst(
      x,
      y,
      ASSET_KEYS.PARTICLE_DIRT,
      {
        speed: { min: 40, max: 145 },
        angle: { min: 0, max: 360 },
        rotate: { min: 0, max: 360 },
        scale: { start: 1.05, end: 0.25 },
        alpha: { start: 0.95, end: 0 },
        lifespan: { min: 280, max: 540 },
        tint: [0x59422f, 0x3f2e21, 0x6e543e],
        emitting: false,
      },
      14,
      580
    );
  }

  public emitPickupSparkle(x: number, y: number, color: number): void {
    this.burst(
      x,
      y,
      ASSET_KEYS.PARTICLE_SPARK,
      {
        speed: { min: 35, max: 120 },
        angle: { min: 210, max: 330 },
        scale: { start: 1.0, end: 0 },
        alpha: { start: 1, end: 0 },
        lifespan: { min: 320, max: 620 },
        tint: [color, 0xffffff],
        blendMode: Phaser.BlendModes.ADD,
        emitting: false,
      },
      14,
      660
    );
  }

  public emitSunriseDisintegrate(x: number, y: number): void {
    this.burst(
      x,
      y,
      ASSET_KEYS.PARTICLE_SPARK,
      {
        speed: { min: 50, max: 190 },
        angle: { min: 220, max: 320 },
        scale: { start: 1.25, end: 0 },
        alpha: { start: 1, end: 0 },
        lifespan: { min: 450, max: 900 },
        tint: [0xfff3b0, 0xffc300, 0xff7b00],
        blendMode: Phaser.BlendModes.ADD,
        emitting: false,
      },
      22,
      950
    );

    this.burst(
      x,
      y,
      ASSET_KEYS.PARTICLE_SOFT,
      {
        speed: { min: 15, max: 75 },
        angle: { min: 230, max: 310 },
        scale: { start: 0.65, end: 1.5 },
        alpha: { start: 0.55, end: 0 },
        lifespan: { min: 380, max: 720 },
        tint: 0xffd166,
        blendMode: Phaser.BlendModes.ADD,
        emitting: false,
      },
      8,
      760
    );
  }

  public spawnFloatingText(x: number, y: number, text: string, color = '#ffe599'): void {
    const label = this.scene.add.text(x, y - 12, text, {
      fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
      fontSize: '15px',
      fontStyle: 'bold',
      color,
      stroke: '#0d0f14',
      strokeThickness: 4,
    });
    label.setOrigin(0.5, 0.5);
    label.setDepth(DEPTH.FLOATING_TEXT);
    label.setScale(0.8);

    this.scene.tweens.add({
      targets: label,
      y: y - 54,
      scaleX: 1.05,
      scaleY: 1.05,
      alpha: { from: 1, to: 0 },
      duration: 950,
      ease: 'Cubic.Out',
      onComplete: () => {
        label.destroy();
      },
    });
  }

  public destroy(): void {
    for (const decal of this.decals) {
      if (decal.active) {
        decal.destroy();
      }
    }
    this.decals.length = 0;
  }

  private burst(
    x: number,
    y: number,
    texture: string,
    config: Phaser.Types.GameObjects.Particles.ParticleEmitterConfig,
    count: number,
    cleanupMs: number
  ): void {
    const emitter = this.scene.add.particles(x, y, texture, config);
    emitter.setDepth(DEPTH.PARTICLES);
    emitter.explode(count, 0, 0);
    this.scene.time.delayedCall(cleanupMs, () => {
      if (emitter.active) {
        emitter.destroy();
      }
    });
  }

  private addGroundDecal(
    x: number,
    y: number,
    texture: string,
    tint: number,
    alpha: number,
    scale: number
  ): void {
    const decal = this.scene.add.image(x, y, texture);
    decal.setDepth(DEPTH.DECAL);
    decal.setTint(tint);
    decal.setAlpha(alpha);
    decal.setScale(scale);
    decal.setRotation(Phaser.Math.FloatBetween(0, Math.PI * 2));

    this.decals.push(decal);
    while (this.decals.length > MAX_GROUND_DECALS) {
      const oldest = this.decals.shift();
      if (oldest && oldest.active) {
        oldest.destroy();
      }
    }
  }
}

import Phaser from 'phaser';
import { ASSET_KEYS, DEPTH } from '../config/constants';
import { LightSource, PickupType } from '../types/game';

interface PickupVisualConfig {
  texture: string;
  tint: number;
  lightRadius: number;
  lightIntensity: number;
  r: number;
  g: number;
  b: number;
  haloScale: number;
}

const PICKUP_VISUALS: Record<PickupType, PickupVisualConfig> = {
  handgun: {
    texture: ASSET_KEYS.PICKUP_HANDGUN,
    tint: 0xffd166,
    lightRadius: 105,
    lightIntensity: 0.62,
    r: 255,
    g: 209,
    b: 102,
    haloScale: 1.55,
  },
  shotgun: {
    texture: ASSET_KEYS.PICKUP_SHOTGUN,
    tint: 0xff9f43,
    lightRadius: 118,
    lightIntensity: 0.7,
    r: 255,
    g: 159,
    b: 67,
    haloScale: 1.7,
  },
  ammo_handgun: {
    texture: ASSET_KEYS.PICKUP_AMMO,
    tint: 0xf4a261,
    lightRadius: 72,
    lightIntensity: 0.38,
    r: 244,
    g: 162,
    b: 97,
    haloScale: 1.2,
  },
  ammo_shotgun: {
    texture: ASSET_KEYS.PICKUP_SHELLS,
    tint: 0xe76f51,
    lightRadius: 76,
    lightIntensity: 0.42,
    r: 231,
    g: 111,
    b: 81,
    haloScale: 1.25,
  },
  medkit: {
    texture: ASSET_KEYS.PICKUP_MEDKIT,
    tint: 0x52e596,
    lightRadius: 88,
    lightIntensity: 0.52,
    r: 82,
    g: 229,
    b: 150,
    haloScale: 1.4,
  },
  flashlight: {
    texture: ASSET_KEYS.PICKUP_FLASHLIGHT,
    tint: 0x7ce8ff,
    lightRadius: 175,
    lightIntensity: 0.95,
    r: 145,
    g: 238,
    b: 255,
    haloScale: 2.25,
  },
};

let nextPickupId = 1;

export class Pickup extends Phaser.Physics.Arcade.Sprite {
  public readonly pickupType: PickupType;
  public readonly pickupId: string;

  private readonly visual: PickupVisualConfig;
  private readonly baseY: number;
  private readonly bobPhase: number;
  private readonly halo: Phaser.GameObjects.Image;

  constructor(scene: Phaser.Scene, x: number, y: number, pickupType: PickupType) {
    const visual = PICKUP_VISUALS[pickupType];
    super(scene, x, y, visual.texture);

    this.pickupType = pickupType;
    this.pickupId = `pickup_${nextPickupId++}`;
    this.visual = visual;
    this.baseY = y;
    this.bobPhase = Phaser.Math.FloatBetween(0, Math.PI * 2);

    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.setDepth(DEPTH.PICKUP);

    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setCircle(16, Math.max(0, (this.width - 32) * 0.5), Math.max(0, (this.height - 32) * 0.5));
    body.setImmovable(true);

    this.halo = scene.add.image(x, y, ASSET_KEYS.PARTICLE_SOFT);
    this.halo.setDepth(DEPTH.PICKUP - 1);
    this.halo.setBlendMode(Phaser.BlendModes.ADD);
    this.halo.setTint(visual.tint);
    this.halo.setScale(visual.haloScale);
    this.halo.setAlpha(pickupType === 'flashlight' ? 0.65 : 0.42);
  }

  public updatePickup(timeMs: number): void {
    if (!this.active) {
      return;
    }

    const wave = Math.sin(timeMs * 0.0042 + this.bobPhase);
    this.y = this.baseY + wave * 4;

    if (this.halo.active) {
      this.halo.setPosition(this.x, this.baseY + 2);
      const pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.0055 + this.bobPhase);
      const baseAlpha = this.pickupType === 'flashlight' ? 0.5 : 0.28;
      const ampAlpha = this.pickupType === 'flashlight' ? 0.35 : 0.22;
      this.halo.setAlpha(baseAlpha + pulse * ampAlpha);
      this.halo.setScale(this.visual.haloScale * (0.92 + pulse * 0.22));
    }
  }

  public getTintColor(): number {
    return this.visual.tint;
  }

  public getLightInfo(): LightSource {
    return {
      id: this.pickupId,
      x: this.x,
      y: this.baseY,
      radius: this.visual.lightRadius,
      intensity: this.visual.lightIntensity,
      r: this.visual.r,
      g: this.visual.g,
      b: this.visual.b,
      flickerSpeed: this.pickupType === 'flashlight' ? 3.5 : 2.2,
      flickerAmount: this.pickupType === 'flashlight' ? 0.14 : 0.08,
      phase: this.bobPhase,
    };
  }

  public override destroy(fromScene?: boolean): void {
    if (this.halo && this.halo.active) {
      this.halo.destroy();
    }
    super.destroy(fromScene);
  }
}

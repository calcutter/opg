import Phaser from 'phaser';
import { ASSET_KEYS, DEPTH, GAME_HEIGHT, GAME_WIDTH } from '../config/constants';

interface FogStop {
  t: number;
  backR: number;
  backG: number;
  backB: number;
  backAlpha: number;
  frontR: number;
  frontG: number;
  frontB: number;
  frontAlpha: number;
}

const FOG_STOPS: readonly FogStop[] = [
  // Midnight: eerie misty blue-silver
  {
    t: 0.0,
    backR: 154,
    backG: 180,
    backB: 214,
    backAlpha: 0.26,
    frontR: 176,
    frontG: 200,
    frontB: 232,
    frontAlpha: 0.18,
  },
  {
    t: 0.45,
    backR: 146,
    backG: 172,
    backB: 210,
    backAlpha: 0.27,
    frontR: 168,
    frontG: 194,
    frontB: 228,
    frontAlpha: 0.19,
  },
  // Witching Hour: thickens slightly, deeper cold slate-blue
  {
    t: 0.56,
    backR: 126,
    backG: 154,
    backB: 194,
    backAlpha: 0.32,
    frontR: 146,
    frontG: 174,
    frontB: 214,
    frontAlpha: 0.23,
  },
  {
    t: 0.65,
    backR: 132,
    backG: 158,
    backB: 198,
    backAlpha: 0.31,
    frontR: 154,
    frontG: 178,
    frontB: 216,
    frontAlpha: 0.22,
  },
  // Pre-dawn: cool violet-silver mist
  {
    t: 0.82,
    backR: 172,
    backG: 170,
    backB: 206,
    backAlpha: 0.26,
    frontR: 192,
    frontG: 186,
    frontB: 220,
    frontAlpha: 0.18,
  },
  // First Light: warm golden-peach morning mist
  {
    t: 0.94,
    backR: 242,
    backG: 192,
    backB: 156,
    backAlpha: 0.21,
    frontR: 248,
    frontG: 208,
    frontB: 170,
    frontAlpha: 0.14,
  },
  // Sunrise: bright warm mist gently thinning out
  {
    t: 1.0,
    backR: 255,
    backG: 230,
    backB: 190,
    backAlpha: 0.11,
    frontR: 255,
    frontG: 240,
    frontB: 210,
    frontAlpha: 0.07,
  },
];

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function rgbToTint(r: number, g: number, b: number): number {
  return ((Math.round(r) & 0xff) << 16) | ((Math.round(g) & 0xff) << 8) | (Math.round(b) & 0xff);
}

export class FogLayer {
  private readonly backFog: Phaser.GameObjects.TileSprite;
  private readonly frontFog: Phaser.GameObjects.TileSprite;

  private readonly backParallax = 1.18;
  private readonly frontParallax = 1.38;

  private driftBackX = 0;
  private driftBackY = 0;
  private driftFrontX = 0;
  private driftFrontY = 0;

  constructor(scene: Phaser.Scene) {
    this.backFog = scene.add
      .tileSprite(0, 0, GAME_WIDTH, GAME_HEIGHT, ASSET_KEYS.FOG_0)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(DEPTH.FOG_BACK)
      .setAlpha(0.26)
      .setTint(0x9ab4d6);

    this.frontFog = scene.add
      .tileSprite(0, 0, GAME_WIDTH, GAME_HEIGHT, ASSET_KEYS.FOG_1)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(DEPTH.FOG_FRONT)
      .setAlpha(0.18)
      .setTint(0xb0c8e8);
  }

  public update(
    dtSec: number,
    camScrollX: number,
    camScrollY: number,
    timeProgress: number
  ): void {
    // Gentle continuous wind drift (slightly different vectors for layered parallax depth)
    this.driftBackX += 14.0 * dtSec;
    this.driftBackY += 4.5 * dtSec;
    this.driftFrontX += 24.0 * dtSec;
    this.driftFrontY -= 6.5 * dtSec;

    this.backFog.tilePositionX = camScrollX * this.backParallax + this.driftBackX;
    this.backFog.tilePositionY = camScrollY * this.backParallax + this.driftBackY;

    this.frontFog.tilePositionX = camScrollX * this.frontParallax + this.driftFrontX;
    this.frontFog.tilePositionY = camScrollY * this.frontParallax + this.driftFrontY;

    // Smoothly interpolate fog tint & opacity across the night-to-dawn cycle
    const p = clamp01(timeProgress);
    let lower = FOG_STOPS[0];
    let upper = FOG_STOPS[FOG_STOPS.length - 1];
    for (let i = 0; i < FOG_STOPS.length - 1; i++) {
      if (p >= FOG_STOPS[i].t && p <= FOG_STOPS[i + 1].t) {
        lower = FOG_STOPS[i];
        upper = FOG_STOPS[i + 1];
        break;
      }
    }

    const span = Math.max(upper.t - lower.t, 0.0001);
    const t = clamp01((p - lower.t) / span);

    const backTint = rgbToTint(
      lerp(lower.backR, upper.backR, t),
      lerp(lower.backG, upper.backG, t),
      lerp(lower.backB, upper.backB, t)
    );
    const frontTint = rgbToTint(
      lerp(lower.frontR, upper.frontR, t),
      lerp(lower.frontG, upper.frontG, t),
      lerp(lower.frontB, upper.frontB, t)
    );

    this.backFog.setTint(backTint);
    this.backFog.setAlpha(lerp(lower.backAlpha, upper.backAlpha, t));

    this.frontFog.setTint(frontTint);
    this.frontFog.setAlpha(lerp(lower.frontAlpha, upper.frontAlpha, t));
  }

  public resize(width: number, height: number): void {
    this.backFog.setSize(width, height);
    this.frontFog.setSize(width, height);
  }

  public setVisible(visible: boolean): void {
    this.backFog.setVisible(visible);
    this.frontFog.setVisible(visible);
  }

  public destroy(): void {
    this.backFog.destroy();
    this.frontFog.destroy();
  }
}

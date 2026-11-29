import Phaser from 'phaser';
import { COLORS, DEPTH } from '../config';
import { EV } from '../core/Events';
import { clamp, mixColor } from '../core/MathUtil';
import type { GameScene } from '../scenes/GameScene';

/**
 * Full-screen colour grade + vignette on the main camera, driven by the day cycle: cold
 * blue with crushed blacks at midnight, amber as the sun comes up, neutral warm at full
 * daylight, with a soft vignette, a little film grain and a red flash when the player is
 * hurt.
 *
 * Implemented as a PostFXPipeline registered on the renderer and attached with
 * `camera.setPostPipeline`. On the Canvas renderer (no pipelines at all) it degrades to a
 * tinted full-screen rectangle that follows the same colour ramp.
 *
 * Grain is generated in the shader from a hash rather than sampled from the `noise`
 * texture: it costs one extra sampler binding per frame to do it the other way, looks
 * identical at these amplitudes, and never breaks if a texture unit is already taken.
 */

const PIPE_KEY = 'OpgColorGrade';
/** Fraction of the dawn ramp spent going blue -> amber (the rest goes amber -> neutral). */
const AMBER_AT = 0.8;

const FRAG = `
#define SHADER_NAME OPG_COLOR_GRADE

precision mediump float;

uniform sampler2D uMainSampler;
uniform vec3  uTint;
uniform float uExposure;
uniform float uSaturation;
uniform float uContrast;
uniform float uVignette;
uniform float uGrain;
uniform float uDamage;
uniform float uTime;
uniform vec2  uRes;

varying vec2 outTexCoord;

void main(void)
{
  vec4 src = texture2D(uMainSampler, outTexCoord);
  vec3 col = max(src.rgb, 0.0);

  // Crush the blacks at night (uContrast > 0), leave them alone by day.
  col = pow(col, vec3(1.0 + uContrast));

  col *= uTint * uExposure;

  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(lum), col, uSaturation);

  // Vignette: smooth, centred, never a hard ring.
  vec2 q = (outTexCoord - 0.5) * vec2(1.0, 0.86);
  float d = dot(q, q) * 2.1;
  col *= 1.0 - uVignette * clamp(d * d * 0.55 + d * 0.45, 0.0, 1.0);

  // Damage flash: push toward blood red and bloom the edges.
  if (uDamage > 0.001) {
    float edge = clamp(d * 1.2, 0.0, 1.0);
    col = mix(col, vec3(0.62, 0.05, 0.07), uDamage * (0.28 + 0.42 * edge));
  }

  // Film grain.
  if (uGrain > 0.0005) {
    vec2 g = outTexCoord * uRes + vec2(uTime * 37.0, uTime * 61.0);
    float n = fract(sin(dot(g, vec2(12.9898, 78.233))) * 43758.5453);
    col += (n - 0.5) * uGrain;
  }

  gl_FragColor = vec4(col, src.a);
}
`;

class GradePipeline extends Phaser.Renderer.WebGL.Pipelines.PostFXPipeline {
  tint: [number, number, number] = [1, 1, 1];
  exposure = 1;
  saturation = 1;
  contrast = 0;
  vignette = 0.7;
  grain = 0.04;
  damage = 0;
  seconds = 0;

  constructor(game: Phaser.Game) {
    super({ game, name: PIPE_KEY, fragShader: FRAG });
  }

  override onPreRender(): void {
    this.set3f('uTint', this.tint[0], this.tint[1], this.tint[2]);
    this.set1f('uExposure', this.exposure);
    this.set1f('uSaturation', this.saturation);
    this.set1f('uContrast', this.contrast);
    this.set1f('uVignette', this.vignette);
    this.set1f('uGrain', this.grain);
    this.set1f('uDamage', this.damage);
    this.set1f('uTime', this.seconds);
    this.set2f('uRes', this.renderer.width, this.renderer.height);
  }
}

/** Night / dawn / day stops for every grade parameter. */
const STOPS = {
  night: { exposure: 1.14, saturation: 0.80, contrast: 0.26, vignette: 0.80, grain: 0.055 },
  dawn: { exposure: 1.05, saturation: 0.98, contrast: 0.10, vignette: 0.58, grain: 0.032 },
  day: { exposure: 1.00, saturation: 1.06, contrast: 0.00, vignette: 0.38, grain: 0.018 },
};

export class ColorGrade {
  private scene: GameScene;
  private strength = 1;
  private pipe: GradePipeline | null = null;
  /** Canvas-renderer fallback. */
  private fallback: Phaser.GameObjects.Rectangle | null = null;
  private dawn = 0;
  private damage = 0;
  private seconds = 0;

  constructor(scene: GameScene) { this.scene = scene; }

  create(): void {
    const game = this.scene.game;

    if (game.renderer.type === Phaser.WEBGL) {
      const renderer = game.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
      const mgr = renderer.pipelines;
      if (!mgr.has(PIPE_KEY)) {
        mgr.addPostPipeline(PIPE_KEY, GradePipeline);
      }
      const cam = this.scene.cameras.main;
      cam.setPostPipeline(PIPE_KEY);
      const got = cam.getPostPipeline(PIPE_KEY);
      const pipe = Array.isArray(got) ? got[0] : got;
      this.pipe = (pipe as GradePipeline) ?? null;
    } else {
      const cam = this.scene.cameras.main;
      this.fallback = this.scene.add
        .rectangle(0, 0, cam.width, cam.height, COLORS.gradeNight, 0.16)
        .setOrigin(0, 0)
        .setScrollFactor(0)
        .setDepth(DEPTH.SCREEN_FX)
        .setBlendMode(Phaser.BlendModes.MULTIPLY);
      this.scene.scale.on('resize', this.onResize, this);
    }

    // Nothing else drives the damage flash, so own it here.
    this.scene.events.on(EV.PLAYER_DAMAGED, this.onDamaged, this);
    this.apply();
  }

  private onResize(size: Phaser.Structs.Size): void {
    this.fallback?.setSize(size.width, size.height);
  }

  private onDamaged(_hp: number, maxHp: number, amount: number): void {
    const bite = clamp(amount / Math.max(1, maxHp * 0.3), 0.3, 1);
    this.damage = Math.max(this.damage, bite);
  }

  /** 0..1 night -> day. */
  setDawn(amount: number): void { this.dawn = clamp(amount, 0, 1); }
  setStrength(s: number): void { this.strength = clamp(s, 0, 1); this.apply(); }
  /** Red pulse when the player is hurt, 0..1. */
  setDamage(amount: number): void { this.damage = clamp(amount, 0, 1); }

  /** Interpolate night -> dawn -> day and push it at the shader (or the fallback rect). */
  private apply(): void {
    const d = this.dawn;
    // Blue -> amber over most of the ramp, then amber -> neutral only at the very end.
    // The amber stretch is deliberately long: the whole point of the run is the sunrise,
    // and it should be golden for as long as the player can see it. Even at full day a
    // quarter of the warmth is kept, so morning reads as morning rather than noon.
    const k = d < AMBER_AT ? d / AMBER_AT : (d - AMBER_AT) / (1 - AMBER_AT);
    const a = d < AMBER_AT ? STOPS.night : STOPS.dawn;
    const b = d < AMBER_AT ? STOPS.dawn : STOPS.day;
    const tint = d < AMBER_AT
      ? mixColor(COLORS.gradeNight, COLORS.gradeDawn, k)
      : mixColor(COLORS.gradeDawn, COLORS.gradeDay, k * 0.72);

    const s = this.strength;
    const mix1 = (x: number, y: number, neutral: number): number => {
      const v = x + (y - x) * k;
      return neutral + (v - neutral) * s;
    };

    if (this.pipe) {
      const r = ((tint >> 16) & 255) / 255;
      const g = ((tint >> 8) & 255) / 255;
      const bl = (tint & 255) / 255;
      // Normalise so the grade recolours without darkening the whole frame.
      const norm = 1 / Math.max(0.4, (r * 0.35 + g * 0.4 + bl * 0.25));
      this.pipe.tint = [
        1 + (r * norm - 1) * s,
        1 + (g * norm - 1) * s,
        1 + (bl * norm - 1) * s,
      ];
      this.pipe.exposure = mix1(a.exposure, b.exposure, 1);
      this.pipe.saturation = mix1(a.saturation, b.saturation, 1);
      this.pipe.contrast = mix1(a.contrast, b.contrast, 0);
      this.pipe.vignette = mix1(a.vignette, b.vignette, 0);
      this.pipe.grain = mix1(a.grain, b.grain, 0);
      this.pipe.damage = this.damage;
      this.pipe.seconds = this.seconds;
    } else if (this.fallback) {
      this.fallback.fillColor = tint;
      const strong = mix1(0.20, 0.06, 0);
      this.fallback.setAlpha(clamp(strong + this.damage * 0.25, 0, 1));
    }
  }

  update(_time: number, dt: number): void {
    this.seconds += dt;
    if (this.damage > 0) {
      // ~0.45 s decay, fast at first.
      this.damage = Math.max(0, this.damage - dt * (1.6 + this.damage * 2.4));
    }
    this.apply();
  }

  destroy(): void {
    this.scene.events.off(EV.PLAYER_DAMAGED, this.onDamaged, this);
    if (this.pipe) {
      this.scene.cameras.main.resetPostPipeline(true);
      this.pipe = null;
    }
    if (this.fallback) {
      this.scene.scale.off('resize', this.onResize, this);
      this.fallback.destroy();
      this.fallback = null;
    }
  }
}

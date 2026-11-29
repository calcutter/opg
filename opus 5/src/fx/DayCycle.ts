import Phaser from 'phaser';
import { RUN, COLORS, FOG, DEPTH } from '../config';
import { EV } from '../core/Events';
import { clamp, smoothstep, mixColor, lerp } from '../core/MathUtil';
import { audio } from '../core/AudioBus';
import type { GameScene } from '../scenes/GameScene';

/**
 * The clock. Drives darkness, ambient colour, fog density, the moon/sun position and the
 * music swap, and declares victory when the sun is up.
 *
 * It also owns the visible sky: a moon that tracks across the top of the screen and sets
 * in the west, a sun that climbs out of the eastern horizon through
 * RUN.dawnStart..RUN.duration, and a warm glow band that spills down from the top edge as
 * morning arrives. All of it is camera-pinned and kept in the top band of the screen so it
 * reads as sky without ever hiding anything the player has to shoot.
 *
 * DEBUG: `?t=230` seeds `elapsed`, so dawn can be inspected without surviving for four
 * minutes first.
 */
export class DayCycle {
  private scene: GameScene;
  /** Seconds elapsed in the run. */
  elapsed = 0;
  private dawnFired = false;
  private lastTickSecond = -1;

  // Sky furniture.
  private moon: Phaser.GameObjects.Image | null = null;
  private moonHalo: Phaser.GameObjects.Image | null = null;
  private sun: Phaser.GameObjects.Image | null = null;
  private sunHalo: Phaser.GameObjects.Image | null = null;
  private skyBand: Phaser.GameObjects.Image | null = null;
  private vw = 0;
  private vh = 0;

  constructor(scene: GameScene) { this.scene = scene; }

  create(): void {
    this.elapsed = 0;
    this.dawnFired = false;
    this.lastTickSecond = -1;

    // Debug time seed: ?t=<seconds>.
    const q = Number(new URLSearchParams(location.search).get('t'));
    if (Number.isFinite(q) && q > 0) {
      this.elapsed = clamp(q, 0, RUN.duration - 0.5);
      if (this.elapsed >= RUN.dawnStart) this.dawnFired = true;
    }

    this.buildSky();

    audio().playMusic(this.elapsed >= RUN.dawnStart ? 'music_dawn' : 'music_night', 1800);
    audio().loop('wind_loop', 0.3);
    audio().loop('night_amb_loop', 0.26);

    this.scene.scale.on('resize', this.onResize, this);
    this.scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy, this);
  }

  private buildSky(): void {
    const cam = this.scene.cameras.main;
    this.vw = cam.width;
    this.vh = cam.height;
    const add = this.scene.add;

    // A wide, soft warm band hugging the top edge — the sky lightening.
    this.skyBand = add.image(0, 0, 'light_soft')
      .setOrigin(0.5, 0.5)
      .setScrollFactor(0)
      .setDepth(DEPTH.FOG + 20)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0);

    this.moonHalo = add.image(0, 0, 'light_soft')
      .setScrollFactor(0)
      .setDepth(DEPTH.FOG + 21)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(0x9ab6e8)
      .setAlpha(0);

    this.moon = add.image(0, 0, 'moon')
      .setScrollFactor(0)
      .setDepth(DEPTH.FOG + 22)
      .setBlendMode(Phaser.BlendModes.SCREEN)
      .setAlpha(0);

    this.sunHalo = add.image(0, 0, 'light_soft')
      .setScrollFactor(0)
      .setDepth(DEPTH.FOG + 21)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(0xffb860)
      .setAlpha(0);

    this.sun = add.image(0, 0, 'sun')
      .setScrollFactor(0)
      .setDepth(DEPTH.FOG + 22)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0);

    this.layoutSky();
  }

  private onResize(size: Phaser.Structs.Size): void {
    this.vw = size.width;
    this.vh = size.height;
    this.layoutSky();
  }

  /** Size the sky elements for the current canvas. Positions are set every frame. */
  private layoutSky(): void {
    const w = this.vw, h = this.vh;
    if (this.skyBand) {
      this.skyBand.setPosition(w * 0.5, 0);
      // light_soft is 128px; stretch it into a shallow band across the whole top.
      this.skyBand.setScale((w * 2.2) / 128, (h * 0.9) / 128);
    }
    this.moonHalo?.setScale(360 / 128);
    this.sunHalo?.setScale(640 / 128);
    this.moon?.setScale(0.74);
  }

  get duration(): number { return RUN.duration; }
  get remaining(): number { return Math.max(0, RUN.duration - this.elapsed); }
  /** 0 at the start of the night, 1 at sunrise. */
  get progress(): number { return clamp(this.elapsed / RUN.duration, 0, 1); }
  /** 0 = broad daylight, 1 = pitch black. */
  get darkness(): number {
    const k = smoothstep(RUN.dawnStart, RUN.duration, this.elapsed);
    return RUN.nightDarkness + (RUN.dayDarkness - RUN.nightDarkness) * k;
  }
  get isDawn(): boolean { return this.elapsed >= RUN.dawnStart; }
  /** 0 before dawn, ramping to 1 at sunrise. */
  get dawnAmount(): number { return smoothstep(RUN.dawnStart, RUN.duration, this.elapsed); }

  /** Night tint for the darkness overlay. */
  get nightColor(): number {
    const d = this.dawnAmount;
    if (d < 0.6) return mixColor(COLORS.night, COLORS.dawn, d / 0.6);
    return mixColor(COLORS.dawn, COLORS.day, (d - 0.6) / 0.4);
  }

  /** Multiplier applied to fog alphas. */
  get fogScale(): number { return 1 + (FOG.dayScale - 1) * this.dawnAmount; }

  update(_time: number, dt: number): void {
    if (this.scene.ended) { this.updateSky(); return; }
    this.elapsed += dt;

    const sec = Math.floor(this.elapsed);
    if (sec !== this.lastTickSecond) {
      this.lastTickSecond = sec;
      this.scene.events.emit(EV.TIME_TICK, this.elapsed, this.remaining, this.progress);
    }

    if (!this.dawnFired && this.elapsed >= RUN.dawnStart) {
      this.dawnFired = true;
      this.scene.events.emit(EV.DAWN_STARTED);
      audio().playMusic('music_dawn', 3200);
      audio().play('dawn_chime', { volume: 0.75 });
      this.scene.events.emit(EV.HUD_MESSAGE, 'THE SKY IS GETTING LIGHTER', 3400, COLORS.uiAccent);
    }

    this.updateSky();

    if (this.elapsed >= RUN.duration) this.scene.win();
  }

  /**
   * Moon arcs from the east down into the west over the whole night and is gone by the
   * time the sun clears the horizon; the sun climbs from below the top edge through the
   * dawn window. Both ride the top band of the screen.
   */
  private updateSky(): void {
    const w = this.vw, h = this.vh;
    const p = this.progress;
    const d = this.dawnAmount;
    const t = this.elapsed;

    if (this.moon && this.moonHalo) {
      // Travels right (east) to left (west), dipping below the horizon near the end.
      const mx = lerp(w * 0.92, w * 0.06, clamp(p / 0.95, 0, 1));
      const arc = Math.sin(clamp(p / 0.95, 0, 1) * Math.PI);
      // The arc deliberately stays below y = 0.22h: the HUD's countdown panel (with its
      // own little moon marker) owns the very top of the screen, and two moons in the
      // same place looks like a bug.
      const my = lerp(h * 0.33, h * 0.23, arc);
      // Fades as it sets and as dawn washes it out.
      const setFade = 1 - smoothstep(0.80, 0.98, p);
      const a = 0.80 * setFade * (1 - d * 0.95);
      this.moon.setPosition(mx, my).setAlpha(Math.max(0, a));
      this.moon.setVisible(a > 0.01);
      this.moonHalo.setPosition(mx, my).setAlpha(Math.max(0, a * 0.30));
      this.moonHalo.setVisible(a > 0.01);
    }

    if (this.sun && this.sunHalo) {
      // Rises in the east over the dawn window, with a touch of overshoot at the top.
      const rise = d;
      // Kept to the right of the screen so it never ends up behind the HUD's dawn arc.
      const sx = lerp(w * 0.90, w * 0.80, rise);
      const sy = lerp(h * 0.34, h * 0.07, smoothstep(0, 1, rise));
      const scale = lerp(0.55, 1.0, rise);
      const a = smoothstep(0.02, 0.45, rise) * 0.9;
      this.sun.setPosition(sx, sy).setScale(scale).setAlpha(a);
      this.sun.setVisible(a > 0.01);
      this.sunHalo.setPosition(sx, sy)
        .setScale((lerp(420, 900, rise)) / 128)
        .setAlpha(a * 0.26);
      this.sunHalo.setVisible(a > 0.01);
    }

    if (this.skyBand) {
      // A faint cold band all night (starlight), warming and brightening into morning.
      const cold = 0.05 + 0.02 * Math.sin(t * 0.21);
      const a = lerp(cold, 0.30, smoothstep(0.05, 0.95, d));
      this.skyBand.setAlpha(a);
      this.skyBand.setTint(mixColor(0x24406e, 0xffc083, smoothstep(0, 0.85, d)));
    }
  }

  destroy(): void {
    this.scene.scale.off('resize', this.onResize, this);
    this.moon?.destroy(); this.moon = null;
    this.moonHalo?.destroy(); this.moonHalo = null;
    this.sun?.destroy(); this.sun = null;
    this.sunHalo?.destroy(); this.sunHalo = null;
    this.skyBand?.destroy(); this.skyBand = null;
  }
}

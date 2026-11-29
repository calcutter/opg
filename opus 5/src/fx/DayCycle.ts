import { RUN, COLORS, FOG } from '../config';
import { EV } from '../core/Events';
import { clamp, smoothstep, mixColor } from '../core/MathUtil';
import { audio } from '../core/AudioBus';
import type { GameScene } from '../scenes/GameScene';

/**
 * The clock. Drives darkness, ambient colour, fog density, the moon/sun position and the
 * music swap, and declares victory when the sun is up.
 */
export class DayCycle {
  private scene: GameScene;
  /** Seconds elapsed in the run. */
  elapsed = 0;
  private dawnFired = false;
  private lastTickSecond = -1;
  private surgeIndex = 0;

  constructor(scene: GameScene) { this.scene = scene; }

  create(): void {
    this.elapsed = 0;
    audio().playMusic('music_night', 1800);
    audio().loop('wind_loop', 0.3);
    audio().loop('night_amb_loop', 0.26);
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
    if (this.scene.ended) return;
    this.elapsed += dt;

    const sec = Math.floor(this.elapsed);
    if (sec !== this.lastTickSecond) {
      this.lastTickSecond = sec;
      this.scene.events.emit(EV.TIME_TICK, this.elapsed, this.remaining, this.progress);
    }

    const surges = this.scene.constructor as unknown;
    void surges;

    if (!this.dawnFired && this.elapsed >= RUN.dawnStart) {
      this.dawnFired = true;
      this.scene.events.emit(EV.DAWN_STARTED);
      audio().playMusic('music_dawn', 3200);
      audio().play('dawn_chime', { volume: 0.75 });
      this.scene.events.emit(EV.HUD_MESSAGE, 'THE SKY IS GETTING LIGHTER', 3400, COLORS.uiAccent);
    }

    if (this.elapsed >= RUN.duration) this.scene.win();
    void this.surgeIndex;
  }
}

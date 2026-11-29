import Phaser from 'phaser';
import { AUDIO } from '../config';
import { SettingsStore } from './Settings';
import { clamp } from './MathUtil';

interface PlayOpts {
  volume?: number;
  rate?: number;
  detune?: number;
  loop?: boolean;
}

/**
 * One audio bus for the whole game. Owns master sfx/music volume, distance attenuation
 * relative to the listener (the player), simple per-key throttling so 40 zombies dying at
 * once doesn't blow out the mix, and music crossfading.
 */
export class AudioBus {
  private game: Phaser.Game;
  private sound: Phaser.Sound.BaseSoundManager;
  private listenerX = 0;
  private listenerY = 0;
  private lastPlay = new Map<string, number>();
  private activePerKey = new Map<string, number>();
  private loops = new Map<string, Phaser.Sound.BaseSound>();
  private musicA: Phaser.Sound.BaseSound | null = null;
  private currentMusicKey = '';
  private unsub: (() => void) | null = null;

  constructor(game: Phaser.Game) {
    this.game = game;
    this.sound = game.sound;
    this.unsub = SettingsStore.onChange(() => this.applyVolumes());
    this.applyVolumes();
  }

  get sfxVolume(): number { return SettingsStore.get().sfxVolume; }
  get musicVolume(): number { return SettingsStore.get().musicVolume; }

  setListener(x: number, y: number): void { this.listenerX = x; this.listenerY = y; }

  private applyVolumes(): void {
    const mv = this.musicVolume;
    if (this.musicA && 'setVolume' in this.musicA) (this.musicA as any).setVolume(mv);
    this.loops.forEach((s, key) => {
      const base = (s as any)._opgBaseVolume ?? 1;
      if ('setVolume' in s) (s as any).setVolume(base * this.sfxVolume);
      void key;
    });
  }

  /** Non-positional sound (UI, player, music stings). */
  play(key: string, opts: PlayOpts = {}): Phaser.Sound.BaseSound | null {
    if (!this.sound.get(key) && !this.game.cache.audio.exists(key)) return null;
    const vol = (opts.volume ?? 1) * this.sfxVolume;
    if (vol <= 0.001) return null;
    if (!this.throttle(key)) return null;
    const s = this.sound.add(key, {
      volume: vol,
      rate: opts.rate ?? 1,
      detune: opts.detune ?? 0,
      loop: !!opts.loop,
    });
    s.once('complete', () => { this.release(key); s.destroy(); });
    s.once('stop', () => { s.destroy(); });
    s.play();
    return s;
  }

  /** Positional sound — attenuated and slightly panned by distance from the listener. */
  playAt(key: string, x: number, y: number, opts: PlayOpts = {}): Phaser.Sound.BaseSound | null {
    const dx = x - this.listenerX;
    const dy = y - this.listenerY;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > AUDIO.maxAudibleDist) return null;
    const t = clamp(
      1 - (d - AUDIO.fullVolumeDist) / (AUDIO.maxAudibleDist - AUDIO.fullVolumeDist),
      0, 1,
    );
    const atten = t * t;
    const vol = (opts.volume ?? 1) * atten;
    if (vol <= 0.004) return null;
    const s = this.play(key, { ...opts, volume: vol });
    if (s && 'setPan' in s) {
      (s as any).setPan(clamp(dx / 900, -0.85, 0.85));
    }
    return s;
  }

  /** Pick one of several variants at random with a touch of pitch variation. */
  playVariant(keys: readonly string[], x: number | null, y: number | null, opts: PlayOpts = {}): void {
    if (!keys.length) return;
    const key = keys[(Math.random() * keys.length) | 0];
    const o = { ...opts, detune: (opts.detune ?? 0) + (Math.random() * 300 - 150) };
    if (x === null || y === null) this.play(key, o);
    else this.playAt(key, x, y, o);
  }

  private throttle(key: string): boolean {
    const now = performance.now();
    const last = this.lastPlay.get(key) ?? -1e9;
    if (now - last < 28) return false;
    const active = this.activePerKey.get(key) ?? 0;
    if (active >= AUDIO.maxConcurrentPerKey) return false;
    this.lastPlay.set(key, now);
    this.activePerKey.set(key, active + 1);
    return true;
  }

  private release(key: string): void {
    const active = this.activePerKey.get(key) ?? 1;
    this.activePerKey.set(key, Math.max(0, active - 1));
  }

  /** Start (or re-tune) a named looping ambience. */
  loop(key: string, baseVolume: number): void {
    if (this.loops.has(key)) return;
    if (!this.game.cache.audio.exists(key)) return;
    const s = this.sound.add(key, { loop: true, volume: baseVolume * this.sfxVolume });
    (s as any)._opgBaseVolume = baseVolume;
    s.play();
    this.loops.set(key, s);
  }

  setLoopVolume(key: string, baseVolume: number): void {
    const s = this.loops.get(key);
    if (!s) return;
    (s as any)._opgBaseVolume = baseVolume;
    if ('setVolume' in s) (s as any).setVolume(baseVolume * this.sfxVolume);
  }

  stopLoop(key: string, fadeMs = 400): void {
    const s = this.loops.get(key);
    if (!s) return;
    this.loops.delete(key);
    const scene = this.game.scene.getScenes(true)[0];
    if (scene && fadeMs > 0) {
      scene.tweens.add({
        targets: s, volume: 0, duration: fadeMs,
        onComplete: () => { s.stop(); s.destroy(); },
      });
    } else { s.stop(); s.destroy(); }
  }

  stopAllLoops(): void {
    [...this.loops.keys()].forEach((k) => this.stopLoop(k, 250));
  }

  get musicKey(): string { return this.currentMusicKey; }

  playMusic(key: string, fadeMs = 1200): void {
    if (this.currentMusicKey === key && this.musicA?.isPlaying) return;
    if (!this.game.cache.audio.exists(key)) return;
    const old = this.musicA;
    const scene = this.game.scene.getScenes(true)[0];
    const target = this.musicVolume;
    const next = this.sound.add(key, { loop: true, volume: 0 });
    next.play();
    this.musicA = next;
    this.currentMusicKey = key;
    if (scene) {
      scene.tweens.add({ targets: next, volume: target, duration: fadeMs });
      if (old) {
        scene.tweens.add({
          targets: old, volume: 0, duration: fadeMs,
          onComplete: () => { old.stop(); old.destroy(); },
        });
      }
    } else {
      if ('setVolume' in next) (next as any).setVolume(target);
      if (old) { old.stop(); old.destroy(); }
    }
  }

  stopMusic(fadeMs = 800): void {
    const old = this.musicA;
    if (!old) return;
    this.musicA = null;
    this.currentMusicKey = '';
    const scene = this.game.scene.getScenes(true)[0];
    if (scene && fadeMs > 0) {
      scene.tweens.add({
        targets: old, volume: 0, duration: fadeMs,
        onComplete: () => { old.stop(); old.destroy(); },
      });
    } else { old.stop(); old.destroy(); }
  }

  duckMusic(to: number, durationMs: number): void {
    if (!this.musicA) return;
    const scene = this.game.scene.getScenes(true)[0];
    if (!scene) return;
    scene.tweens.add({ targets: this.musicA, volume: this.musicVolume * to, duration: durationMs * 0.3, yoyo: true, hold: durationMs * 0.4 });
  }

  destroy(): void { this.unsub?.(); this.stopAllLoops(); this.stopMusic(0); }
}

let bus: AudioBus | null = null;
export function initAudioBus(game: Phaser.Game): AudioBus {
  bus = new AudioBus(game);
  return bus;
}
export function audio(): AudioBus {
  if (!bus) throw new Error('AudioBus not initialised');
  return bus;
}

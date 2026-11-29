import Phaser from 'phaser';
import { AUDIO_KEYS } from '../config/constants';
import { settingsManager } from './SettingsManager';

export interface SfxOptions {
  volume?: number;
  rate?: number;
  detune?: number;
  cooldownMs?: number;
}

type VolumeAdjustableSound = Phaser.Sound.BaseSound & {
  setVolume?: (value: number) => unknown;
  volume?: number;
};

export class AudioManager {
  private static instance: AudioManager | null = null;

  private soundManager: Phaser.Sound.BaseSoundManager | null = null;
  private audioCache: Phaser.Cache.BaseCache | null = null;
  private music: VolumeAdjustableSound | null = null;
  private currentMusicKey: string | null = null;
  private pendingMusicKey: string | null = null;
  private duckFactor = 1;
  private lastPlayedMs: Map<string, number> = new Map();
  private unsubscribeSettings: (() => void) | null = null;
  private unlockBound = false;

  constructor() {
    this.unsubscribeSettings = settingsManager.onChange(() => {
      this.applyMusicVolume();
    });
  }

  public static getInstance(): AudioManager {
    if (!AudioManager.instance) {
      AudioManager.instance = new AudioManager();
    }
    return AudioManager.instance;
  }

  public init(scene: Phaser.Scene): void {
    this.soundManager = scene.game.sound;
    this.audioCache = scene.cache.audio;

    this.bindAudioUnlock();

    if (this.soundManager.locked) {
      this.soundManager.once(Phaser.Sound.Events.UNLOCKED, () => {
        this.onAudioUnlocked();
      });
    } else if (this.pendingMusicKey) {
      const key = this.pendingMusicKey;
      this.pendingMusicKey = null;
      this.playMusic(key);
    }

    this.applyMusicVolume();
  }

  public playMusic(key: string = AUDIO_KEYS.MUSIC_NIGHT): void {
    if (!this.soundManager) {
      this.pendingMusicKey = key;
      return;
    }

    if (this.audioCache && !this.audioCache.exists(key)) {
      return;
    }

    if (this.music && this.currentMusicKey === key) {
      if (this.music.isPlaying) {
        this.applyMusicVolume();
        return;
      }
      if (this.music.isPaused) {
        this.music.resume();
        this.applyMusicVolume();
        return;
      }
    }

    if (this.soundManager.locked) {
      this.pendingMusicKey = key;
      return;
    }

    this.stopMusic();

    const volume = this.computeMusicVolume();
    const sound = this.soundManager.add(key, {
      loop: true,
      volume,
    }) as VolumeAdjustableSound;

    this.music = sound;
    this.currentMusicKey = key;
    this.pendingMusicKey = null;
    sound.play();
  }

  public stopMusic(): void {
    this.pendingMusicKey = null;
    if (this.music) {
      try {
        this.music.stop();
        this.music.destroy();
      } catch {
        // Ignore teardown errors if sound manager already cleared
      }
      this.music = null;
    }
    this.currentMusicKey = null;
  }

  public duckMusic(factor: number): void {
    this.duckFactor = Phaser.Math.Clamp(factor, 0, 1);
    this.applyMusicVolume();
  }

  public playSfx(key: string, opts?: SfxOptions): void {
    if (!this.soundManager || this.soundManager.locked) {
      return;
    }
    if (this.audioCache && !this.audioCache.exists(key)) {
      return;
    }

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const cooldownMs = opts?.cooldownMs ?? 0;
    if (cooldownMs > 0) {
      const last = this.lastPlayedMs.get(key) ?? -Infinity;
      if (now - last < cooldownMs) {
        return;
      }
    }

    const effectiveVolume = Phaser.Math.Clamp(
      (opts?.volume ?? 1) * settingsManager.sfxVolume,
      0,
      1
    );
    if (effectiveVolume <= 0.001) {
      return;
    }

    this.lastPlayedMs.set(key, now);

    this.soundManager.play(key, {
      volume: effectiveVolume,
      rate: opts?.rate ?? 1,
      detune: opts?.detune ?? 0,
    });
  }

  public destroy(): void {
    this.stopMusic();
    if (this.unsubscribeSettings) {
      this.unsubscribeSettings();
      this.unsubscribeSettings = null;
    }
    this.lastPlayedMs.clear();
  }

  private computeMusicVolume(): number {
    return Phaser.Math.Clamp(settingsManager.musicVolume * this.duckFactor, 0, 1);
  }

  private applyMusicVolume(): void {
    if (!this.music) return;
    const vol = this.computeMusicVolume();
    if (typeof this.music.setVolume === 'function') {
      this.music.setVolume(vol);
    } else if (typeof this.music.volume === 'number') {
      this.music.volume = vol;
    }
  }

  private onAudioUnlocked(): void {
    if (this.pendingMusicKey) {
      const key = this.pendingMusicKey;
      this.pendingMusicKey = null;
      this.playMusic(key);
    } else {
      this.applyMusicVolume();
    }
  }

  private bindAudioUnlock(): void {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;

    const tryUnlock = () => {
      const sm = this.soundManager;
      if (!sm) return;

      const unlockable = sm as unknown as { unlock?: () => void };
      if (sm.locked && typeof unlockable.unlock === 'function') {
        unlockable.unlock();
      }

      const webAudio = sm as Phaser.Sound.WebAudioSoundManager;
      if (webAudio.context && webAudio.context.state === 'suspended') {
        void webAudio.context.resume().then(() => {
          this.onAudioUnlocked();
        });
      }

      if (!sm.locked) {
        window.removeEventListener('pointerdown', tryUnlock);
        window.removeEventListener('touchstart', tryUnlock);
        window.removeEventListener('keydown', tryUnlock);
      }
    };

    window.addEventListener('pointerdown', tryUnlock, { passive: true });
    window.addEventListener('touchstart', tryUnlock, { passive: true });
    window.addEventListener('keydown', tryUnlock, { passive: true });
  }
}

export const audioManager = AudioManager.getInstance();

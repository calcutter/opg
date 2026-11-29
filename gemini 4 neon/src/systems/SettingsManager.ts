import { GameSettings } from '../types/game';

const STORAGE_KEY = 'opg_settings_v1';

const DEFAULT_SETTINGS: GameSettings = {
  sfxVolume: 0.8,
  musicVolume: 0.55,
  fullscreen: false,
};

export type SettingsListener = (settings: GameSettings) => void;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export class SettingsManager {
  private static instance: SettingsManager | null = null;

  private settings: GameSettings;
  private listeners: Set<SettingsListener> = new Set();

  constructor() {
    this.settings = this.load();
    this.bindFullscreenChangeListener();
  }

  public static getInstance(): SettingsManager {
    if (!SettingsManager.instance) {
      SettingsManager.instance = new SettingsManager();
    }
    return SettingsManager.instance;
  }

  public getSettings(): GameSettings {
    return { ...this.settings };
  }

  public get sfxVolume(): number {
    return this.settings.sfxVolume;
  }

  public get musicVolume(): number {
    return this.settings.musicVolume;
  }

  public get fullscreen(): boolean {
    return this.settings.fullscreen;
  }

  public isDesktop(): boolean {
    if (typeof window === 'undefined') return true;
    if (window.opgDesktop?.isElectron) return true;

    const coarsePointer =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;
    const finePointer =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: fine)').matches;

    if (coarsePointer && !finePointer) {
      return false;
    }

    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const isMobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
    if (isMobileUA && coarsePointer) {
      return false;
    }

    return true;
  }

  public setSfxVolume(volume: number): void {
    const next = clamp01(volume);
    if (Math.abs(next - this.settings.sfxVolume) < 0.0001) return;
    this.settings.sfxVolume = next;
    this.save();
    this.notify();
  }

  public setMusicVolume(volume: number): void {
    const next = clamp01(volume);
    if (Math.abs(next - this.settings.musicVolume) < 0.0001) return;
    this.settings.musicVolume = next;
    this.save();
    this.notify();
  }

  public async setFullscreen(enabled: boolean): Promise<boolean> {
    const applied = await this.applyFullscreen(enabled);
    if (this.settings.fullscreen !== applied) {
      this.settings.fullscreen = applied;
      this.save();
      this.notify();
    }
    return applied;
  }

  public update(partial: Partial<GameSettings>): void {
    let changed = false;

    if (typeof partial.sfxVolume === 'number') {
      const next = clamp01(partial.sfxVolume);
      if (Math.abs(next - this.settings.sfxVolume) >= 0.0001) {
        this.settings.sfxVolume = next;
        changed = true;
      }
    }

    if (typeof partial.musicVolume === 'number') {
      const next = clamp01(partial.musicVolume);
      if (Math.abs(next - this.settings.musicVolume) >= 0.0001) {
        this.settings.musicVolume = next;
        changed = true;
      }
    }

    if (typeof partial.fullscreen === 'boolean' && partial.fullscreen !== this.settings.fullscreen) {
      this.settings.fullscreen = partial.fullscreen;
      changed = true;
      void this.applyFullscreen(partial.fullscreen);
    }

    if (changed) {
      this.save();
      this.notify();
    }
  }

  public async applyFullscreen(enabled: boolean): Promise<boolean> {
    if (typeof window === 'undefined') return false;

    try {
      if (window.opgDesktop?.setFullscreen) {
        const result = await window.opgDesktop.setFullscreen(enabled);
        return Boolean(result);
      }

      if (typeof document === 'undefined') return false;

      if (enabled) {
        if (!document.fullscreenElement && document.documentElement?.requestFullscreen) {
          await document.documentElement.requestFullscreen();
        }
        return Boolean(document.fullscreenElement);
      } else {
        if (document.fullscreenElement && document.exitFullscreen) {
          await document.exitFullscreen();
        }
        return Boolean(document.fullscreenElement);
      }
    } catch {
      return typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false;
    }
  }

  public async syncFullscreenState(): Promise<void> {
    if (typeof window === 'undefined') return;
    try {
      let actual = this.settings.fullscreen;
      if (window.opgDesktop?.getFullscreen) {
        actual = await window.opgDesktop.getFullscreen();
      } else if (typeof document !== 'undefined') {
        actual = Boolean(document.fullscreenElement);
      }
      if (actual !== this.settings.fullscreen) {
        this.settings.fullscreen = actual;
        this.save();
        this.notify();
      }
    } catch {
      // Ignore fullscreen query failures in restricted environments
    }
  }

  public onChange(cb: SettingsListener): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private notify(): void {
    const snapshot = this.getSettings();
    for (const cb of this.listeners) {
      cb(snapshot);
    }
  }

  private load(): GameSettings {
    try {
      if (typeof window === 'undefined' || !window.localStorage) {
        return { ...DEFAULT_SETTINGS };
      }
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      const parsed = JSON.parse(raw) as Partial<GameSettings>;
      return {
        sfxVolume:
          typeof parsed.sfxVolume === 'number'
            ? clamp01(parsed.sfxVolume)
            : DEFAULT_SETTINGS.sfxVolume,
        musicVolume:
          typeof parsed.musicVolume === 'number'
            ? clamp01(parsed.musicVolume)
            : DEFAULT_SETTINGS.musicVolume,
        fullscreen:
          typeof parsed.fullscreen === 'boolean'
            ? parsed.fullscreen
            : DEFAULT_SETTINGS.fullscreen,
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  private save(): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }

  private bindFullscreenChangeListener(): void {
    if (typeof document === 'undefined') return;
    document.addEventListener('fullscreenchange', () => {
      if (typeof window !== 'undefined' && window.opgDesktop?.isElectron) {
        return;
      }
      const isFs = Boolean(document.fullscreenElement);
      if (isFs !== this.settings.fullscreen) {
        this.settings.fullscreen = isFs;
        this.save();
        this.notify();
      }
    });
  }
}

export const settingsManager = SettingsManager.getInstance();

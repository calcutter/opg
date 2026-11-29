import type { Settings } from './types';
import { AUDIO } from '../config';

const KEY = 'opg.settings.v1';

const DEFAULTS: Settings = {
  sfxVolume: AUDIO.defaultSfxVolume,
  musicVolume: AUDIO.defaultMusicVolume,
  fullscreen: false,
  showFps: false,
  screenShake: true,
};

/** Persisted user settings. Safe if localStorage is unavailable (private mode, file://). */
class SettingsStoreImpl {
  private data: Settings = { ...DEFAULTS };
  private listeners = new Set<(s: Settings) => void>();

  load(): Settings {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Settings>;
        this.data = { ...DEFAULTS, ...parsed };
      }
    } catch {
      /* ignore */
    }
    return this.data;
  }

  get(): Readonly<Settings> { return this.data; }

  set<K extends keyof Settings>(key: K, value: Settings[K]): void {
    if (this.data[key] === value) return;
    this.data[key] = value;
    this.save();
    this.listeners.forEach((l) => l(this.data));
  }

  patch(partial: Partial<Settings>): void {
    Object.assign(this.data, partial);
    this.save();
    this.listeners.forEach((l) => l(this.data));
  }

  onChange(fn: (s: Settings) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  reset(): void { this.data = { ...DEFAULTS }; this.save(); this.listeners.forEach((l) => l(this.data)); }

  private save(): void {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* ignore */ }
  }
}

export const SettingsStore = new SettingsStoreImpl();
export { DEFAULTS as DEFAULT_SETTINGS };

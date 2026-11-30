import Phaser from 'phaser';
import { STORAGE_KEY } from '../config.js';

/**
 * Persisted player settings. Lives in localStorage under STORAGE_KEY.
 * Emits 'change' (key, value) whenever `set()` is called.
 *
 * Fields: sfxVolume (0..1), musicVolume (0..1), fullscreen (bool), seenHelp (bool)
 */
const DEFAULTS = Object.freeze({
  sfxVolume: 0.8,
  musicVolume: 0.6,
  fullscreen: false,
  seenHelp: false,
});
const KEYS = Object.keys(DEFAULTS);

class Settings extends Phaser.Events.EventEmitter {
  constructor() {
    super();
    Object.assign(this, DEFAULTS);
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return this;
      const data = JSON.parse(raw);
      for (const k of KEYS) {
        if (data[k] === undefined || data[k] === null) continue;
        this[k] = this._sanitize(k, data[k]);
      }
    } catch (e) { /* storage unavailable or corrupt: keep defaults */ }
    return this;
  }

  save() {
    try {
      const out = {};
      for (const k of KEYS) out[k] = this[k];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(out));
    } catch (e) { /* ignore (private mode, quota) */ }
    return this;
  }

  /** Set a value, persist it and notify listeners ('change', key, value). */
  set(key, value) {
    const v = this._sanitize(key, value);
    if (this[key] === v) return this;
    this[key] = v;
    this.save();
    this.emit('change', key, v);
    return this;
  }

  get(key) { return this[key]; }

  reset() {
    for (const k of KEYS) this.set(k, DEFAULTS[k]);
    return this;
  }

  _sanitize(key, value) {
    switch (key) {
      case 'sfxVolume':
      case 'musicVolume': {
        const n = Number(value);
        return Number.isFinite(n) ? Phaser.Math.Clamp(n, 0, 1) : DEFAULTS[key];
      }
      case 'fullscreen':
      case 'seenHelp':
        return !!value;
      default:
        return value;
    }
  }
}

export const settings = new Settings();
export default settings;

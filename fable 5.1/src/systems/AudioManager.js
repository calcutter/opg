// STUB - replaced by the UI agent. API is the contract.
import { settings } from './Settings.js';
class AudioManager {
  init(game) { this.game = game; }
  play(key, opts = {}) {
    const sm = this.game && this.game.sound;
    if (!sm || !this.game.cache.audio.exists(key)) return null;
    return sm.play(key, { volume: (opts.volume ?? 1) * settings.sfxVolume, rate: opts.rate ?? 1, detune: opts.detune ?? 0 });
  }
  playAt(key, x, y, lx, ly, opts = {}) { return this.play(key, opts); }
  playMusic(key) {}
  stopMusic() {}
}
export const audio = new AudioManager();

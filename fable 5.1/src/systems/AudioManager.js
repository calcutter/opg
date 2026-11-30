import Phaser from 'phaser';
import { settings } from './Settings.js';
import { MUSIC, SFX } from '../config.js';

/**
 * Global audio facade (singleton `audio`). Every call guards against missing
 * audio keys so the game runs before the audio assets exist.
 *
 *   audio.init(game)
 *   audio.play(key, { volume, rate, detune, loop })        -> sound | null
 *   audio.playAt(key, x, y, listenerX, listenerY, opts)    -> sound | null   (distance falloff + stereo pan)
 *   audio.playMusic(key, { fade = 800, volume = 1 })       crossfades, loops, obeys musicVolume
 *   audio.stopMusic({ fade = 600 })
 *   audio.playLoop(key, { volume, rate, fade })            idempotent ambience loops (sfx bus)
 *   audio.stopLoop(key, { fade = 300 })
 *   audio.setSfxVolume(v) / audio.setMusicVolume(v)        (also driven live by settings 'change')
 *   audio.unlock()                                          resume a suspended WebAudio context
 */
const MAX_CONCURRENT = 24;
const RETRIGGER_MS = 40;
const FALLOFF_PX = 1100;
const PAN_PX = 720;

class AudioManager {
  constructor() {
    this.game = null;
    this.sm = null;
    this.music = null;
    this.musicKey = null;
    this.loops = new Map();
    this.lastPlay = new Map();
    this.fades = new Set();
    this.muted = false;
    this._prevMute = false;
    this._unlockBound = null;
  }

  init(game) {
    if (this.game) return this;
    this.game = game;
    this.sm = game.sound;
    window.__opgAudio = this;   // debug handle

    settings.on('change', (key, value) => {
      if (key === 'sfxVolume') this.setSfxVolume(value);
      else if (key === 'musicVolume') this.setMusicVolume(value);
    });

    // iOS / autoplay policies: Phaser unlocks on the first touch/click, but we
    // also nudge the context ourselves in case it was suspended later.
    this._unlockBound = () => this.unlock();
    window.addEventListener('pointerdown', this._unlockBound, { passive: true });
    window.addEventListener('touchend', this._unlockBound, { passive: true });
    window.addEventListener('keydown', this._unlockBound, { passive: true });

    // Mute while the page is hidden, restore afterwards.
    game.events.on(Phaser.Core.Events.HIDDEN, () => this._onHidden());
    game.events.on(Phaser.Core.Events.VISIBLE, () => this._onVisible());
    document.addEventListener('visibilitychange', () => (document.hidden ? this._onHidden() : this._onVisible()));

    // Drive fades off the game step so they stop when the tab stops ticking.
    game.events.on(Phaser.Core.Events.STEP, (time, delta) => this._stepFades(delta));
    return this;
  }

  // ------------------------------------------------------------------ helpers
  /** Cache keys are the manifest keys ('menu', 'ui_click'); file names ('music_menu') are accepted as aliases. */
  resolve(key) {
    if (!key || !this.game) return key;
    if (this.game.cache.audio.exists(key)) return key;
    for (const [k, v] of Object.entries(MUSIC)) if (v === key) return k;
    for (const [k, v] of Object.entries(SFX)) if (v === key) return k;
    return key;
  }

  has(key) {
    return !!(this.game && key && this.game.cache.audio.exists(key));
  }

  get sfxVolume() { return settings.sfxVolume; }
  get musicVolume() { return settings.musicVolume; }

  _activeCount() {
    let n = 0;
    for (const s of this.sm.sounds) if (s.isPlaying) n++;
    return n;
  }

  _add(key, cfg) {
    try { return this.sm.add(key, cfg); } catch (e) { return null; }
  }

  // ---------------------------------------------------------------------- sfx
  play(key, opts = {}) {
    key = this.resolve(key);
    if (!this.sm || !this.has(key)) return null;
    const now = performance.now();
    const last = this.lastPlay.get(key) || 0;
    if (now - last < RETRIGGER_MS) return null;
    if (this._activeCount() >= MAX_CONCURRENT) return null;
    this.lastPlay.set(key, now);

    const base = opts.volume ?? 1;
    const s = this._add(key, {
      volume: Phaser.Math.Clamp(base * this.sfxVolume, 0, 1),
      rate: opts.rate ?? 1,
      detune: opts.detune ?? 0,
      loop: !!opts.loop,
    });
    if (!s) return null;
    s.__opgBase = base;
    s.__opgSfx = true;
    if (!opts.loop) {
      s.once(Phaser.Sound.Events.COMPLETE, () => { if (!s.pendingRemove) s.destroy(); });
    }
    try { s.play(); } catch (e) { s.destroy(); return null; }
    return s;
  }

  /** Positional play: linear falloff to 0 at ~1100px, stereo pan from dx. */
  playAt(key, x, y, listenerX, listenerY, opts = {}) {
    const dx = x - listenerX;
    const dy = y - listenerY;
    const d = Math.hypot(dx, dy);
    const att = Phaser.Math.Clamp(1 - d / FALLOFF_PX, 0, 1);
    if (att <= 0.02) return null;
    const s = this.play(key, { ...opts, volume: (opts.volume ?? 1) * att });
    if (s && typeof s.setPan === 'function') {
      s.setPan(Phaser.Math.Clamp(dx / PAN_PX, -1, 1) * 0.8);
    }
    return s;
  }

  playLoop(key, opts = {}) {
    key = this.resolve(key);
    if (!this.sm || !this.has(key)) return null;
    const existing = this.loops.get(key);
    if (existing && !existing.pendingRemove) {
      if (!existing.isPlaying) existing.play();
      return existing;
    }
    const base = opts.volume ?? 1;
    const s = this._add(key, { loop: true, rate: opts.rate ?? 1, volume: opts.fade ? 0 : Phaser.Math.Clamp(base * this.sfxVolume, 0, 1) });
    if (!s) return null;
    s.__opgBase = base;
    s.__opgSfx = true;
    s.__opgLoop = true;
    this.loops.set(key, s);
    try { s.play(); } catch (e) { s.destroy(); this.loops.delete(key); return null; }
    if (opts.fade) this._fade(s, 0, base, opts.fade, 'sfx');
    return s;
  }

  stopLoop(key, opts = {}) {
    key = this.resolve(key);
    const s = this.loops.get(key);
    if (!s) return;
    this.loops.delete(key);
    const fade = opts.fade ?? 300;
    if (fade > 0 && s.isPlaying) {
      this._fade(s, s.__opgBase ?? 1, 0, fade, 'sfx', () => this._kill(s));
    } else {
      this._kill(s);
    }
  }

  stopAllLoops(opts) {
    for (const key of [...this.loops.keys()]) this.stopLoop(key, opts);
  }

  // -------------------------------------------------------------------- music
  playMusic(key, opts = {}) {
    key = this.resolve(key);
    if (!this.sm) return null;
    const fade = opts.fade ?? 800;
    const base = opts.volume ?? 1;
    if (this.music && this.musicKey === key && !this.music.pendingRemove) {
      if (!this.music.isPlaying) this.music.play();
      return this.music;
    }
    if (!this.has(key)) { this.stopMusic({ fade }); this.musicKey = key; return null; }

    const old = this.music;
    if (old) {
      this._fade(old, old.__opgBase ?? 1, 0, fade, 'music', () => this._kill(old));
    }
    const s = this._add(key, { loop: true, volume: 0 });
    if (!s) return null;
    s.__opgBase = base;
    s.__opgMusic = true;
    this.music = s;
    this.musicKey = key;
    try { s.play(); } catch (e) { s.destroy(); this.music = null; return null; }
    this._fade(s, 0, base, fade, 'music');
    return s;
  }

  stopMusic(opts = {}) {
    const s = this.music;
    this.music = null;
    this.musicKey = null;
    if (!s) return;
    const fade = opts.fade ?? 600;
    if (fade > 0 && s.isPlaying) this._fade(s, s.__opgBase ?? 1, 0, fade, 'music', () => this._kill(s));
    else this._kill(s);
  }

  // ------------------------------------------------------------------- volume
  setSfxVolume(v) {
    if (!this.sm) return;
    for (const s of this.sm.sounds) {
      if (s.__opgSfx && !this._isFading(s)) s.setVolume(Phaser.Math.Clamp((s.__opgBase ?? 1) * v, 0, 1));
    }
  }

  setMusicVolume(v) {
    const s = this.music;
    if (s && !this._isFading(s)) s.setVolume(Phaser.Math.Clamp((s.__opgBase ?? 1) * v, 0, 1));
  }

  // -------------------------------------------------------------------- state
  unlock() {
    if (!this.sm) return;
    const ctx = this.sm.context;
    if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      ctx.resume().catch(() => {});
    }
  }

  get locked() { return !!(this.sm && this.sm.locked); }

  /** Run cb once the sound manager is unlocked (immediately if it already is). */
  onUnlocked(cb) {
    if (!this.sm) return;
    if (!this.sm.locked) { cb(); return; }
    this.sm.once(Phaser.Sound.Events.UNLOCKED, cb);
  }

  _onHidden() {
    if (!this.sm || this.muted) return;
    this.muted = true;
    this._prevMute = this.sm.mute;
    this.sm.mute = true;
  }

  _onVisible() {
    if (!this.sm || !this.muted) return;
    this.muted = false;
    this.sm.mute = this._prevMute;
    this.unlock();
  }

  // -------------------------------------------------------------------- fades
  _isFading(s) {
    for (const f of this.fades) if (f.sound === s) return true;
    return false;
  }

  _fade(sound, fromBase, toBase, ms, bus, onDone) {
    // cancel other fades on this sound
    for (const f of [...this.fades]) if (f.sound === sound) this.fades.delete(f);
    if (ms <= 0) {
      sound.setVolume(Phaser.Math.Clamp(toBase * (bus === 'music' ? this.musicVolume : this.sfxVolume), 0, 1));
      sound.__opgBase = toBase;
      if (onDone) onDone();
      return;
    }
    this.fades.add({ sound, fromBase, toBase, ms, t: 0, bus, onDone });
  }

  _stepFades(delta) {
    if (!this.fades.size) return;
    for (const f of [...this.fades]) {
      const s = f.sound;
      if (!s || s.pendingRemove || !s.manager) { this.fades.delete(f); continue; }
      f.t += delta;
      const p = Phaser.Math.Clamp(f.t / f.ms, 0, 1);
      const base = f.fromBase + (f.toBase - f.fromBase) * p;
      const bus = f.bus === 'music' ? this.musicVolume : this.sfxVolume;
      s.setVolume(Phaser.Math.Clamp(base * bus, 0, 1));
      if (p >= 1) {
        s.__opgBase = f.toBase;
        this.fades.delete(f);
        if (f.onDone) f.onDone();
      }
    }
  }

  _kill(s) {
    if (!s) return;
    try { s.stop(); } catch (e) { /* ignore */ }
    try { s.destroy(); } catch (e) { /* ignore */ }
  }
}

export const audio = new AudioManager();
export default audio;

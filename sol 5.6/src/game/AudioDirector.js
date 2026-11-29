import { loadSettings, saveSettings } from '../state.js';

const clamp = (n) => Math.max(0, Math.min(1, Number.isFinite(+n) ? +n : 0));

/** Lightweight generative audio engine. All sounds are synthesized with WebAudio. */
export class AudioDirector {
  constructor(game) {
    this.game = game;
    this.settings = loadSettings();
    this.ctx = null;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.musicTimer = null;
    this.musicStep = 0;
    this.musicNodes = new Set();
    this.enabled = true;
    this._unlock = () => this.resume();
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this._unlock, { passive: true });
      window.addEventListener('keydown', this._unlock, { passive: true });
      window.addEventListener('touchstart', this._unlock, { passive: true });
    }
  }

  ensure() {
    if (this.ctx || typeof window === 'undefined') return this.ctx;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) { this.enabled = false; return null; }
    try {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.musicBus = this.ctx.createGain();
      this.sfxBus = this.ctx.createGain();
      this.master.gain.value = .82;
      this.musicBus.gain.value = clamp(this.settings.music ?? .55);
      this.sfxBus.gain.value = clamp(this.settings.sfx ?? .7);
      this.musicBus.connect(this.master); this.sfxBus.connect(this.master);
      this.master.connect(this.ctx.destination);
    } catch { this.enabled = false; }
    return this.ctx;
  }

  async resume() {
    const ctx = this.ensure();
    if (!ctx) return false;
    try { if (ctx.state === 'suspended') await ctx.resume(); } catch { return false; }
    return ctx.state === 'running';
  }

  setVolumes(music, sfx) {
    if (music && typeof music === 'object') ({ music, sfx } = music);
    if (music != null) this.settings.music = clamp(music);
    if (sfx != null) this.settings.sfx = clamp(sfx);
    const ctx = this.ensure();
    if (ctx) {
      const t = ctx.currentTime;
      this.musicBus.gain.setTargetAtTime(clamp(this.settings.music), t, .03);
      this.sfxBus.gain.setTargetAtTime(clamp(this.settings.sfx), t, .03);
    }
    try { saveSettings(this.settings); } catch { /* private browsing */ }
    return { music: this.settings.music, sfx: this.settings.sfx };
  }
  setMusicVolume(v) { return this.setVolumes(v, null); }
  setSfxVolume(v) { return this.setVolumes(null, v); }

  tone(freq, duration = .1, options = {}) {
    const ctx = this.ensure(); if (!ctx || !this.enabled) return null;
    const when = Math.max(ctx.currentTime, options.when ?? ctx.currentTime);
    const osc = ctx.createOscillator(); const gain = ctx.createGain();
    osc.type = options.type || 'square';
    osc.frequency.setValueAtTime(Math.max(20, freq), when);
    if (options.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, options.to), when + duration);
    const volume = options.volume ?? .12;
    gain.gain.setValueAtTime(.0001, when);
    gain.gain.exponentialRampToValueAtTime(Math.max(.0002, volume), when + Math.min(.018, duration * .2));
    gain.gain.exponentialRampToValueAtTime(.0001, when + duration);
    osc.connect(gain); gain.connect(options.bus || this.sfxBus);
    osc.start(when); osc.stop(when + duration + .02);
    if (options.music) this.musicNodes.add(osc);
    osc.onended = () => { this.musicNodes.delete(osc); try { osc.disconnect(); gain.disconnect(); } catch {} };
    return osc;
  }

  noise(duration = .1, options = {}) {
    const ctx = this.ensure(); if (!ctx || !this.enabled) return null;
    const when = Math.max(ctx.currentTime, options.when ?? ctx.currentTime);
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate); const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i += 1) { const white = Math.random() * 2 - 1; last = last * (options.brown ? .96 : .25) + white * (options.brown ? .04 : .75); data[i] = last; }
    const src = ctx.createBufferSource(); const filter = ctx.createBiquadFilter(); const gain = ctx.createGain();
    filter.type = options.filter || 'lowpass'; filter.frequency.value = options.frequency || 1800; filter.Q.value = options.q || .5;
    gain.gain.setValueAtTime(options.volume ?? .12, when); gain.gain.exponentialRampToValueAtTime(.0001, when + duration);
    src.buffer = buffer; src.connect(filter); filter.connect(gain); gain.connect(options.bus || this.sfxBus); src.start(when);
    return src;
  }

  sfx(name = 'ui', opts = {}) {
    const ctx = this.ensure(); if (!ctx || !this.enabled || this.settings.sfx <= 0) return;
    const volume = (opts.volume ?? 1); const now = ctx.currentTime;
    const t = (f, d, o = {}) => this.tone(f, d, { volume: (o.volume ?? .12) * volume, ...o });
    const n = (d, o = {}) => this.noise(d, { volume: (o.volume ?? .12) * volume, ...o });
    switch (String(name).toLowerCase()) {
      case 'handgun': case 'pistol': case 'shoot': case 'shot':
        n(.075, { frequency: 2600, volume: .2 }); t(145, .09, { to: 72, type: 'square', volume: .16 }); break;
      case 'shotgun':
        n(.22, { frequency: 1300, q: 1.2, volume: .35, brown: true }); t(82, .22, { to: 38, type: 'sawtooth', volume: .22 }); break;
      case 'shovel': case 'swing':
        n(.16, { frequency: 850, volume: .12 }); t(420, .15, { to: 95, type: 'sine', volume: .14 }); break;
      case 'hit': case 'enemyhit': case 'impact':
        n(.08, { frequency: 700, volume: .16 }); t(105, .08, { to: 58, volume: .11 }); break;
      case 'hurt': case 'playerhurt':
        t(190, .22, { to: 72, type: 'sawtooth', volume: .18 }); n(.1, { frequency: 500, volume: .1 }); break;
      case 'crate': case 'break':
        n(.2, { frequency: 920, q: 2, brown: true, volume: .22 }); [0, .035, .07].forEach((d, i) => t(180 - i * 27, .06, { when: now + d, volume: .07 })); break;
      case 'pickup': case 'powerup':
        [440, 660, 880].forEach((f, i) => t(f, .12, { when: now + i * .075, type: 'sine', volume: .13 })); break;
      case 'health':
        [392, 523, 659].forEach((f, i) => t(f, .16, { when: now + i * .08, type: 'sine', volume: .11 })); break;
      case 'empty':
        n(.025, { frequency: 3500, volume: .08 }); t(1150, .025, { volume: .05 }); break;
      case 'zombie': case 'groan':
        t(82 + Math.random() * 25, .48, { to: 48, type: 'sawtooth', volume: .08 }); break;
      case 'skeleton':
        [0, .045, .09].forEach((d) => n(.035, { when: now + d, frequency: 4200, volume: .07 })); break;
      case 'death': case 'gameover':
        [220, 185, 147, 110].forEach((f, i) => t(f, .33, { when: now + i * .18, type: 'triangle', volume: .13 })); break;
      case 'win': case 'victory': case 'dawn':
        [262, 330, 392, 523].forEach((f, i) => t(f, .55, { when: now + i * .14, type: 'sine', volume: .13 })); break;
      case 'torch':
        n(.055, { frequency: 1600 + Math.random() * 900, volume: .025, brown: true }); break;
      case 'ui': case 'click': default:
        t(520, .055, { type: 'sine', volume: .08 }); t(780, .05, { when: now + .035, type: 'sine', volume: .045 });
    }
  }
  playSfx(name, options) { return this.sfx(name, options); }
  play(name, options) { return this.sfx(name, options); }

  playMusic() {
    if (this.musicTimer) return;
    const ctx = this.ensure(); if (!ctx) return;
    this.resume();
    // Sparse mountain-night pulse in D minor. Notes are scheduled slightly
    // ahead, so it stays steady even when a scene has a busy update frame.
    const tick = () => {
      // Do not queue a pile of notes while iOS is waiting for its first gesture.
      if (!this.ctx || this.ctx.state !== 'running') return;
      const when = this.ctx.currentTime + .04;
      const roots = [73.42, 73.42, 65.41, 58.27, 73.42, 87.31, 65.41, 58.27];
      const root = roots[this.musicStep % roots.length];
      this.tone(root, 1.1, { when, type: 'sine', volume: .055, bus: this.musicBus, music: true });
      this.tone(root * 2, .28, { when, type: 'triangle', volume: .025, bus: this.musicBus, music: true });
      if (this.musicStep % 2 === 0) this.tone(root * [3, 2.5, 2.4, 3.2][(this.musicStep / 2) % 4 | 0], .75, { when: when + .25, type: 'sine', volume: .023, bus: this.musicBus, music: true });
      if (this.musicStep % 4 === 3) this.noise(.8, { when, brown: true, frequency: 420, volume: .012, bus: this.musicBus });
      this.musicStep += 1;
    };
    tick(); this.musicTimer = window.setInterval(tick, 750);
  }
  startMusic() { return this.playMusic(); }

  stopMusic(fade = .35) {
    if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = null; }
    const ctx = this.ctx;
    if (ctx && this.musicBus) {
      const target = clamp(this.settings.music);
      this.musicBus.gain.cancelScheduledValues(ctx.currentTime);
      this.musicBus.gain.setTargetAtTime(.0001, ctx.currentTime, Math.max(.02, fade / 3));
      window.setTimeout(() => { if (this.musicBus && !this.musicTimer) this.musicBus.gain.value = target; }, Math.max(100, fade * 1200));
    }
    this.musicNodes.forEach((node) => { try { node.stop(); } catch {} }); this.musicNodes.clear();
  }

  destroy() {
    this.stopMusic(0);
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this._unlock); window.removeEventListener('keydown', this._unlock); window.removeEventListener('touchstart', this._unlock);
    }
    try { this.ctx?.close(); } catch {} this.ctx = null;
  }
}

export default AudioDirector;

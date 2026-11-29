// AudioManager — singleton wrapper over Phaser 4's sound manager.
// - sfx(): per-key throttling, per-key concurrency caps (pooled Sound instances), random detune
// - music: looping tracks with crossfades, deferred start while WebAudio is locked
// - volumes come from settings (sfxVolume / musicVolume, 0..1) and follow EVT.SETTINGS_CHANGED
// - suspends all audio while the page is hidden
// Every method is a silent no-op for unknown/undecoded keys or before init().
import Phaser from 'phaser';
import { EVT } from '../game/constants.js';
import { getSettings } from '../game/settings.js';

// Max simultaneous instances per key (default DEFAULT_CAP). STEAL keys restart their oldest
// instance when full (rapid-fire weapons, steps); others just drop the new request.
const DEFAULT_CAP = 3;
const CAPS = {
    sfx_handgun: 5, sfx_shotgun: 3, sfx_enemy_hit: 4, sfx_enemy_die: 4, sfx_emerge: 4, sfx_shovel_hit: 3,
    sfx_zombie_groan_1: 2, sfx_zombie_groan_2: 2, sfx_skeleton_rattle: 3, sfx_crate_break: 3, sfx_footstep: 2,
    sfx_ui_hover: 2, sfx_ui_click: 2, sfx_pickup: 2, sfx_health: 2, sfx_wave: 1, sfx_victory: 1, sfx_player_die: 1,
    sfx_player_hurt: 2, sfx_shovel_swing: 3
};
const STEAL = new Set(['sfx_handgun', 'sfx_shotgun', 'sfx_footstep', 'sfx_ui_hover', 'sfx_ui_click', 'sfx_shovel_swing']);

const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export const AudioManager = {
    game: null,
    sfxVolume: 0.8,
    musicVolume: 0.6,
    _pools: new Map(), // key -> Sound[]
    _last: new Map(), // key -> last play time (ms)
    _tracks: [], // { key, sound, base, gain, from, to, t, dur, stopAtEnd }
    _current: null, // current music track (or null)
    _pending: null, // { key, opts } waiting for unlock
    _hiddenPaused: null,
    _bound: false,

    init(game) {
        if (!game) return;
        if (this.game && this.game !== game) this._unbind();
        this.game = game;
        try {
            const s = getSettings(game);
            this.sfxVolume = clamp01(s.sfxVolume ?? this.sfxVolume);
            this.musicVolume = clamp01(s.musicVolume ?? this.musicVolume);
        } catch (e) { /* settings unavailable: keep defaults */ }
        if (this._bound) return;
        this._bound = true;
        this._onSettings = (s) => {
            if (!s) return;
            if (s.sfxVolume !== undefined) this.setSfxVolume(s.sfxVolume);
            if (s.musicVolume !== undefined) this.setMusicVolume(s.musicVolume);
        };
        this._onStep = (time, delta) => this._update(delta);
        this._onUnlocked = () => this._flushPending();
        this._onVisibility = () => this._visibility(document.hidden);
        game.events.on(EVT.SETTINGS_CHANGED, this._onSettings);
        game.events.on(Phaser.Core.Events.STEP, this._onStep);
        game.sound?.on?.(Phaser.Sound.Events.UNLOCKED, this._onUnlocked);
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this._onVisibility);
        game.events.once(Phaser.Core.Events.DESTROY, () => this._unbind());
    },

    _unbind() {
        const g = this.game;
        if (!g || !this._bound) return;
        g.events.off(EVT.SETTINGS_CHANGED, this._onSettings);
        g.events.off(Phaser.Core.Events.STEP, this._onStep);
        g.sound?.off?.(Phaser.Sound.Events.UNLOCKED, this._onUnlocked);
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this._onVisibility);
        this._bound = false;
        this._pools.clear(); this._last.clear(); this._tracks = []; this._current = null; this._pending = null;
    },

    _has(key) {
        const g = this.game;
        return !!(g && g.sound && key && g.cache.audio.exists(key));
    },

    // ------------------------------------------------------------------ SFX
    /**
     * Play a sound effect. opts: { volume=1, rate=1, detune=0 (± random cents), throttleMs=30, cap }
     * Returns the Phaser Sound instance or null if skipped.
     */
    sfx(key, opts = {}) {
        try {
            if (!this._has(key)) return null;
            const snd = this.game.sound;
            if (snd.locked) return null; // can't be heard yet; don't queue a burst for later
            const { volume = 1, rate = 1, detune = 0, throttleMs = 30, cap = CAPS[key] ?? DEFAULT_CAP } = opts;
            const vol = this.sfxVolume * volume;
            if (vol <= 0.001) return null;
            const t = now();
            const last = this._last.get(key);
            if (last !== undefined && t - last < throttleMs) return null;

            let pool = this._pools.get(key);
            if (!pool) { pool = []; this._pools.set(key, pool); }
            let s = null;
            for (const p of pool) if (!p.isPlaying && !p.isPaused) { s = p; break; }
            if (!s) {
                if (pool.length < cap) { s = snd.add(key); pool.push(s); }
                else if (STEAL.has(key)) {
                    s = pool[0];
                    for (const p of pool) if (p._opgT < s._opgT) s = p;
                    s.stop();
                } else return null;
            }
            this._last.set(key, t);
            s._opgT = t;
            s.play({ volume: vol, rate, detune: detune ? (Math.random() * 2 - 1) * detune : 0, loop: false });
            return s;
        } catch (e) {
            return null;
        }
    },

    // ------------------------------------------------------------------ Music
    /** Loop a music track, crossfading from whatever is playing. No restart if the same key is current. */
    playMusic(key, opts = {}) {
        try {
            if (!this._has(key)) return;
            const { fadeMs = 800, volume = 1 } = opts;
            let cur = this._current;
            if (!cur) { // same track still fading out after stopMusic()? revive it instead of restarting
                const old = this._tracks.find((tr) => tr.key === key);
                if (old) { this._current = cur = old; }
            }
            if (cur && cur.key === key) {
                cur.base = volume;
                if (cur.to < 1 || cur.stopAtEnd) this._fade(cur, 1, fadeMs, false);
                this._pending = null;
                return;
            }
            if (this.game.sound.locked) { this._pending = { key, opts }; return; }
            this._pending = null;
            if (cur) this._fade(cur, 0, fadeMs, true);
            const sound = this.game.sound.add(key, { loop: true, volume: 0 });
            const track = { key, sound, base: volume, gain: fadeMs > 0 ? 0 : 1, from: 0, to: 1, t: 0, dur: 0, stopAtEnd: false };
            this._tracks.push(track);
            this._current = track;
            sound.play({ loop: true, volume: this._trackVol(track) });
            if (fadeMs > 0) this._fade(track, 1, fadeMs, false);
        } catch (e) { /* ignore */ }
    },

    stopMusic(fadeMs = 600) {
        this._pending = null;
        const cur = this._current;
        this._current = null;
        if (cur) this._fade(cur, 0, fadeMs, true);
    },

    /** Key of the music that is playing (or about to, once unlocked); null if none. */
    get currentMusic() { return this._current?.key ?? this._pending?.key ?? null; },

    setSfxVolume(v) {
        this.sfxVolume = clamp01(v);
    },

    setMusicVolume(v) {
        this.musicVolume = clamp01(v);
        for (const tr of this._tracks) this._applyVol(tr);
    },

    // ------------------------------------------------------------------ internals
    _trackVol(tr) { return Math.max(0, tr.base * tr.gain * this.musicVolume); },
    _applyVol(tr) { try { tr.sound.setVolume(this._trackVol(tr)); } catch (e) { /* destroyed */ } },

    _fade(tr, to, ms, stopAtEnd) {
        tr.from = tr.gain; tr.to = to; tr.t = 0; tr.dur = Math.max(0, ms); tr.stopAtEnd = stopAtEnd;
        if (tr.dur === 0) { tr.gain = to; this._applyVol(tr); if (stopAtEnd && to === 0) this._kill(tr); }
    },

    _kill(tr) {
        try { tr.sound.stop(); tr.sound.destroy(); } catch (e) { /* ignore */ }
        const i = this._tracks.indexOf(tr);
        if (i >= 0) this._tracks.splice(i, 1);
        if (this._current === tr) this._current = null;
    },

    _update(delta) {
        if (!this._tracks.length) return;
        for (let i = this._tracks.length - 1; i >= 0; i--) {
            const tr = this._tracks[i];
            if (tr.dur > 0 && tr.t < tr.dur) {
                tr.t = Math.min(tr.dur, tr.t + delta);
                const u = tr.t / tr.dur;
                // equal-power-ish curve for crossfades
                tr.gain = tr.from + (tr.to - tr.from) * (tr.to > tr.from ? Math.sin(u * Math.PI / 2) : 1 - Math.cos(u * Math.PI / 2));
                this._applyVol(tr);
                if (tr.t >= tr.dur && tr.stopAtEnd && tr.to === 0) this._kill(tr);
            }
        }
    },

    _flushPending() {
        const p = this._pending;
        this._pending = null;
        if (p) this.playMusic(p.key, p.opts);
    },

    _visibility(hidden) {
        const snd = this.game?.sound;
        if (!snd) return;
        try {
            const ctx = snd.context;
            if (ctx) { // WebAudio: suspend the whole context
                // Phaser's WebAudio update() resumes the context every frame unless gameLostFocus is set
                if (hidden) { if (ctx.state === 'running') { snd.gameLostFocus = true; ctx.suspend(); this._hiddenPaused = true; } }
                else if (this._hiddenPaused) { snd.gameLostFocus = false; if (!snd.locked) ctx.resume(); this._hiddenPaused = null; }
                return;
            }
            // HTML5 audio fallback
            if (hidden) {
                this._hiddenPaused = [];
                snd.sounds?.forEach((s) => { if (s.isPlaying) { s.pause(); this._hiddenPaused.push(s); } });
            } else if (Array.isArray(this._hiddenPaused)) {
                this._hiddenPaused.forEach((s) => { try { s.resume(); } catch (e) { /* ignore */ } });
                this._hiddenPaused = null;
            }
        } catch (e) { /* ignore */ }
    }
};

import Phaser from 'phaser';
import { AUDIO_KEYS, FONT, COLORS } from '../../game/constants.js';
import { AudioManager } from '../../audio/AudioManager.js';
import { updateSettings, getSettings } from '../../game/settings.js';

// Dev scene: /?scene=AudioTest
// Click a key to play it. Keyboard: ↑/↓ select, Space/Enter play, M night music, N menu music,
// S stop music, [ / ] sfx volume, - / = music volume, R rapid-fire test (handgun ×12).
// window.__audioTest.check() → { total, decoded, missing[] } for headless smoke tests.
export class AudioTest extends Phaser.Scene {
    constructor() { super('AudioTest'); }

    create() {
        const keys = [...AUDIO_KEYS.sfx, ...AUDIO_KEYS.music];
        this.keysList = keys;
        this.sel = 0;
        this.add.text(30, 20, 'AUDIO TEST', { fontFamily: FONT, fontSize: '32px', color: COLORS.uiAccent });
        this.status = this.add.text(30, 62, '', { fontFamily: FONT, fontSize: '18px', color: COLORS.uiDim });
        this.items = keys.map((k, i) => {
            const col = Math.floor(i / 13), row = i % 13;
            const ok = this.cache.audio.exists(k);
            const dur = ok ? this._duration(k) : 0;
            const t = this.add.text(30 + col * 470, 110 + row * 52, `${ok ? '▶' : '✖'} ${k}  ${ok ? dur.toFixed(2) + 's' : 'MISSING'}`, {
                fontFamily: FONT, fontSize: '22px', color: ok ? COLORS.uiText : COLORS.uiDanger,
                backgroundColor: '#1b1e29', padding: { x: 10, y: 8 }
            }).setInteractive({ useHandCursor: true });
            t.on('pointerover', () => { this.sel = i; this._refresh(); AudioManager.sfx('sfx_ui_hover'); });
            t.on('pointerdown', () => this._play(k));
            return t;
        });
        this.add.text(30, this.scale.height - 40,
            '↑/↓ select · Space play · M night · N menu · S stop · [ ] sfx vol · - = music vol · R rapid-fire',
            { fontFamily: FONT, fontSize: '18px', color: COLORS.uiDim });

        const kb = this.input.keyboard;
        kb.on('keydown-UP', () => { this.sel = (this.sel + keys.length - 1) % keys.length; this._refresh(); });
        kb.on('keydown-DOWN', () => { this.sel = (this.sel + 1) % keys.length; this._refresh(); });
        kb.on('keydown-SPACE', () => this._play(keys[this.sel]));
        kb.on('keydown-ENTER', () => this._play(keys[this.sel]));
        kb.on('keydown-M', () => AudioManager.playMusic('music_night', { fadeMs: 1500 }));
        kb.on('keydown-N', () => AudioManager.playMusic('music_menu', { fadeMs: 1500 }));
        kb.on('keydown-S', () => AudioManager.stopMusic(1000));
        const vol = (k, d) => { const s = getSettings(this.game); updateSettings(this.game, { [k]: Math.max(0, Math.min(1, Math.round((s[k] + d) * 10) / 10)) }); };
        kb.on('keydown-OPEN_BRACKET', () => vol('sfxVolume', -0.1));
        kb.on('keydown-CLOSED_BRACKET', () => vol('sfxVolume', 0.1));
        kb.on('keydown-MINUS', () => vol('musicVolume', -0.1));
        kb.on('keydown-PLUS', () => vol('musicVolume', 0.1));
        kb.on('keydown-R', () => {
            for (let i = 0; i < 12; i++) this.time.delayedCall(i * 60, () => AudioManager.sfx('sfx_handgun', { detune: 60 }));
        });

        window.__audioTest = {
            check: () => {
                const missing = keys.filter((k) => !this.cache.audio.exists(k));
                return {
                    total: keys.length, decoded: keys.length - missing.length, missing,
                    locked: this.sound.locked, soundManager: this.sound.constructor?.name,
                    durations: Object.fromEntries(keys.map((k) => [k, +this._duration(k).toFixed(2)]))
                };
            },
            playAll: () => AUDIO_KEYS.sfx.map((k) => [k, !!AudioManager.sfx(k, { throttleMs: 0 })]),
            throttleTest: () => { // 10 calls same frame → only 1 should play; caps limit instances
                const r = []; for (let i = 0; i < 10; i++) r.push(!!AudioManager.sfx('sfx_enemy_hit'));
                return r.filter(Boolean).length;
            },
            capTest: () => {
                const r = []; for (let i = 0; i < 10; i++) r.push(!!AudioManager.sfx('sfx_enemy_hit', { throttleMs: 0 }));
                return r.filter(Boolean).length;
            },
            missingNoop: () => { AudioManager.sfx('nope'); AudioManager.playMusic('nope'); AudioManager.sfx(undefined); return true; },
            music: () => ({ current: AudioManager.currentMusic, tracks: AudioManager._tracks.map((t) => ({ key: t.key, gain: +t.gain.toFixed(2), vol: +t.sound.volume.toFixed(3) })) })
        };
        this._refresh();
    }

    _duration(k) {
        const b = this.cache.audio.get(k);
        return b && typeof b.duration === 'number' ? b.duration : 0;
    }

    _play(k) {
        if (k.startsWith('music_')) AudioManager.playMusic(k, { fadeMs: 1000 });
        else AudioManager.sfx(k, { throttleMs: 0, detune: k === 'sfx_footstep' ? 80 : 0 });
    }

    _refresh() {
        this.items.forEach((t, i) => t.setBackgroundColor(i === this.sel ? '#3a2f1e' : '#1b1e29'));
    }

    update() {
        const s = getSettings(this.game);
        this.status.setText(`locked: ${this.sound.locked}   music: ${AudioManager.currentMusic ?? '—'}   `
            + `sfx vol ${Math.round(s.sfxVolume * 100)}%   music vol ${Math.round(s.musicVolume * 100)}%   `
            + `decoded ${this.items.length - this.keysList.filter((k) => !this.cache.audio.exists(k)).length}/${this.items.length}`);
    }
}

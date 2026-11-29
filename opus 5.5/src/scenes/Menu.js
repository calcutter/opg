import Phaser from 'phaser';
import { SCENES } from '../game/constants.js';
import { isElectron } from '../game/platform.js';
import { getSettings, applyFullscreen } from '../game/settings.js';
import { AudioManager } from '../audio/AudioManager.js';
import { buildBackdrop } from '../ui/Backdrop.js';
import { Button } from '../ui/Button.js';
import { makeText, uiK, safeInsets, fmtTime, UI, FONT_TITLE, onResize } from '../ui/theme.js';
import { uiTex } from '../ui/uiTextures.js';
import { loadBest } from '../ui/best.js';

let fullscreenApplied = false;

export class Menu extends Phaser.Scene {
    constructor() { super(SCENES.MENU); }

    create() {
        this.modal = false;
        this.leaving = false;
        this.input.setDefaultCursor('default');
        if (!fullscreenApplied) {
            fullscreenApplied = true;
            // Electron can enter fullscreen without a user gesture; browsers can't (toggle lives in Settings).
            if (isElectron && getSettings(this.game).fullscreen) applyFullscreen(this.game, true);
        }
        try { AudioManager.playMusic('music_menu', { fadeMs: 1200 }); } catch (e) { /* optional */ }

        this.build();
        onResize(this, () => this.build());

        const kb = this.input.keyboard;
        if (kb) {
            kb.on('keydown-ENTER', () => { if (!this.modal) this.startGame(); });
            kb.on('keydown-SPACE', () => { if (!this.modal) this.startGame(); });
        }
        this.events.on('settings-closed', () => { this.time.delayedCall(60, () => { this.modal = false; }); });
        this.events.once('shutdown', () => this.events.off('settings-closed'));
        this.cameras.main.fadeIn(600, 0, 0, 0);
    }

    build() {
        this.tweens.killAll();
        this.time.removeAllEvents();
        this.children.removeAll(true);
        const W = this.scale.width, H = this.scale.height;
        const k = uiK(this);
        const ins = safeInsets(this);
        this.bd = buildBackdrop(this, 'night');

        // ---- title ----
        const ty = H * 0.25;
        const tSize = Math.round(Math.min(230, H * 0.27));
        const glow = this.add.image(W / 2, ty, uiTex(this, 'light_radial')).setTint(0xf08030).setBlendMode(Phaser.BlendModes.ADD)
            .setScale(tSize * 4.2 / 256, tSize * 2 / 256).setAlpha(0.28);
        const title = makeText(this, W / 2, ty, 'OPG', {
            size: tSize, font: FONT_TITLE, spacing: Math.round(tSize * 0.14), strokeW: Math.round(tSize * 0.06), stroke: '#140a04',
            shadow: { x: 0, y: 0, blur: Math.round(tSize * 0.18), color: 'rgba(240,140,40,0.75)' }
        });
        const grd = title.context.createLinearGradient(0, title.height * 0.2, 0, title.height * 0.85);
        grd.addColorStop(0, '#fff4dc'); grd.addColorStop(0.55, '#e8d6b0'); grd.addColorStop(1, '#b07a3a');
        title.setFill(grd);
        // subtle candle flicker on the title & its glow
        const flick = () => {
            const dip = Math.random() < 0.08;
            const a = dip ? 0.55 + Math.random() * 0.2 : 0.9 + Math.random() * 0.1;
            title.setAlpha(a);
            glow.setAlpha((dip ? 0.12 : 0.22) + Math.random() * 0.1);
            this.time.delayedCall(dip ? 50 + Math.random() * 60 : 90 + Math.random() * 220, flick);
        };
        flick();
        this.tweens.add({ targets: title, scale: 1.015, duration: 2600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });

        const tagY = ty + tSize * 0.62;
        const tag = makeText(this, W / 2, tagY, 'Survive until dawn', {
            size: Math.round(Math.max(38, 34 * k)), font: FONT_TITLE, italic: true, bold: false, color: '#eadfc4', spacing: 6
        });
        const g = this.add.graphics();
        const lw = Math.min(220 * k, W * 0.18), gap = tag.width / 2 + 26;
        g.lineStyle(2, UI.border, 0.9);
        g.lineBetween(W / 2 - gap - lw, tagY, W / 2 - gap, tagY);
        g.lineBetween(W / 2 + gap, tagY, W / 2 + gap + lw, tagY);
        g.fillStyle(UI.accentN, 0.9);
        for (const x of [W / 2 - gap - 4, W / 2 + gap + 4]) g.fillTriangle(x - 6, tagY, x, tagY - 6, x + 6, tagY).fillTriangle(x - 6, tagY, x, tagY + 6, x + 6, tagY);
        tag.setAlpha(0); g.setAlpha(0);
        this.tweens.add({ targets: [tag, g], alpha: 1, duration: 1400, delay: 500 });

        // ---- buttons ----
        const bw = Math.round(380 * k), bh = Math.round(84 * k), bgap = Math.round(22 * k);
        const items = [['START', () => this.startGame(), true], ['SETTINGS', () => this.openSettings()]];
        if (isElectron && window.opgNative && window.opgNative.quit) items.push(['QUIT', () => window.opgNative.quit()]);
        const bestH = 50 * k;
        const avail = H - ins.bottom - bestH - (tagY + 60 * k);
        const totalH = items.length * bh + (items.length - 1) * bgap;
        let by = tagY + 60 * k + Math.max(0, (avail - totalH) * 0.42) + bh / 2;
        this.buttons = items.map(([label, fn, accent], i) => {
            const b = new Button(this, W / 2, by + i * (bh + bgap), label, { width: bw, height: bh, onClick: fn, accent });
            b.setAlpha(0); b.y += 20;
            this.tweens.add({ targets: b, alpha: 1, y: b.y - 20, duration: 600, delay: 700 + i * 120, ease: 'Cubic.easeOut' });
            return b;
        });

        // ---- best record ----
        const best = loadBest();
        if (best && (best.time > 0 || best.kills > 0)) {
            const parts = [`Best: ${fmtTime(best.time)} survived`, `${best.kills} kills`];
            if (best.wins) parts.push(`${best.wins} dawn${best.wins === 1 ? '' : 's'} seen`);
            makeText(this, W / 2, H - ins.bottom - 22 * k, parts.join('   ·   '), { size: Math.round(26 * k), color: UI.dim, bold: false });
        }
    }

    update(time, delta) {
        if (this.bd) this.bd.update(time, delta);
    }

    startGame() {
        if (this.leaving || this.modal) return;
        this.leaving = true;
        try { AudioManager.stopMusic(600); } catch (e) { /* optional */ }
        this.cameras.main.fadeOut(450, 0, 0, 0);
        this.cameras.main.once('camerafadeoutcomplete', () => this.scene.start(SCENES.GAME));
    }

    openSettings() {
        if (this.modal || this.leaving) return;
        this.modal = true;
        this.input.enabled = false;
        this.scene.launch(SCENES.SETTINGS, { returnTo: SCENES.MENU });
    }
}

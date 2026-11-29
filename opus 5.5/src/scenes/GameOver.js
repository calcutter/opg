import Phaser from 'phaser';
import { SCENES, RUN_SECONDS } from '../game/constants.js';
import { AudioManager } from '../audio/AudioManager.js';
import { buildBackdrop } from '../ui/Backdrop.js';
import { addPanel } from '../ui/Panel.js';
import { Button } from '../ui/Button.js';
import { makeText, fitText, uiK, safeInsets, fmtTime, UI, FONT_TITLE, onResize } from '../ui/theme.js';
import { uiTex } from '../ui/uiTextures.js';
import { recordRun } from '../ui/best.js';

// End screen for both outcomes. data: { victory, time (seconds survived), kills, seed }
// Test: ?scene=GameOver&victory=1&time=300&kills=212   /   ?scene=GameOver&time=143&kills=57
export class GameOver extends Phaser.Scene {
    constructor() { super(SCENES.GAMEOVER); }

    init(data) {
        const q = new URLSearchParams(location.search);
        const d = data && (data.victory !== undefined || data.time !== undefined) ? data
            : { victory: q.get('victory') === '1', time: Number(q.get('time') || 0), kills: Number(q.get('kills') || 0) };
        let time = Number(d.time) || 0;
        if (time > RUN_SECONDS * 5) time /= 1000; // tolerate milliseconds
        this.result = { victory: !!d.victory, time: d.victory ? Math.max(time, RUN_SECONDS) : time, kills: Math.max(0, Math.floor(Number(d.kills) || 0)), seed: d.seed };
        this.leaving = false;
    }

    create() {
        // Game/HUD may still be running if Game launched us instead of starting us.
        for (const k of [SCENES.HUD, SCENES.PAUSE, SCENES.SETTINGS]) if (this.scene.isActive(k) || this.scene.isPaused(k)) this.scene.stop(k);
        if (this.scene.isActive(SCENES.GAME) || this.scene.isPaused(SCENES.GAME)) this.scene.stop(SCENES.GAME);
        this.scene.bringToTop();
        this.input.setDefaultCursor('default');
        this.rec = recordRun(this.result);
        this.build(true);
        onResize(this, () => this.build(false));
        const kb = this.input.keyboard;
        if (kb) {
            kb.on('keydown-ENTER', () => this.go(SCENES.GAME));
            kb.on('keydown-ESC', () => this.go(SCENES.MENU));
        }
        this.time.delayedCall(this.result.victory ? 2500 : 1800, () => {
            try { AudioManager.playMusic('music_menu', { fadeMs: 2500 }); } catch (e) { /* optional */ }
        });
        this.cameras.main.fadeIn(this.result.victory ? 1400 : 900, this.result.victory ? 255 : 0, this.result.victory ? 230 : 0, this.result.victory ? 190 : 0);
    }

    build(animate) {
        this.tweens.killAll();
        this.children.removeAll(true);
        const { victory, time, kills } = this.result;
        const { best, newTime, newKills } = this.rec;
        const W = this.scale.width, H = this.scale.height;
        const ins = safeInsets(this);
        const k = Math.min(uiK(this), (H - ins.top - ins.bottom) / 700); // keep the whole column on screen
        this.bd = buildBackdrop(this, victory ? 'dawn' : 'blood');
        if (!victory) this.add.rectangle(0, 0, W, H, 0x0a0410, 0.35).setOrigin(0);

        // ---- headline ----
        const ty = Math.max(ins.top + 70 * k, H * 0.16);
        const tSize = Math.round(Math.min(96 * Math.min(k, 1.4), W / 14));
        const headline = victory ? 'YOU SURVIVED THE NIGHT' : 'THE NIGHT CLAIMED YOU';
        const title = makeText(this, W / 2, ty, headline, {
            size: tSize, font: FONT_TITLE, spacing: Math.round(tSize * 0.08), strokeW: Math.round(tSize * 0.08),
            stroke: victory ? '#3a1a08' : '#08040a',
            color: victory ? '#fff0c8' : '#e8d8d0',
            shadow: { x: 0, y: 0, blur: Math.round(tSize * 0.35), color: victory ? 'rgba(255,170,60,0.95)' : 'rgba(200,20,30,0.95)' }
        });
        fitText(title, W - ins.left - ins.right - 20 * k);
        if (!victory) {
            const grd = title.context.createLinearGradient(0, title.height * 0.25, 0, title.height * 0.8);
            grd.addColorStop(0, '#f0e6e0'); grd.addColorStop(1, '#b03a3a');
            title.setFill(grd);
        }
        const sub = victory ? 'The sun rises over the village. The dead return to the earth.' : `The dead kept rising. You lasted ${fmtTime(time)}.`;
        const subT = makeText(this, W / 2, ty + tSize * 0.85, sub, { size: Math.round(28 * k), font: FONT_TITLE, italic: true, bold: false, color: victory ? '#ffe8c8' : '#c8b8c8', wrap: W - ins.left - ins.right });

        // ---- stats panel ----
        const pw = Math.min(W - ins.left - ins.right, Math.round(620 * k));
        const rowH = Math.round(50 * k);
        const ph = Math.round(rowH * 4 + 50 * k);
        const bh = Math.round(80 * k);
        const free = H - ins.bottom - (subT.y + subT.height / 2 + 30 * k);
        const blockH = ph + 30 * k + bh;
        const py = subT.y + subT.height / 2 + 24 * k + Math.max(0, (free - blockH) * 0.4) + ph / 2;
        const panel = this.add.container(W / 2, py);
        panel.add(addPanel(this, 0, 0, pw, ph, 'panel'));
        const rows = [
            ['Time survived', fmtTime(time), newTime && time > 0, 'time'],
            ['Undead slain', String(kills), newKills && kills > 0, 'kills'],
            ['Best time', fmtTime(best.time), false],
            ['Most kills', String(best.kills), false]
        ];
        const lx = -pw / 2 + 50 * k, rx = pw / 2 - 50 * k;
        let y = -ph / 2 + 25 * k + rowH / 2;
        const counters = [];
        rows.forEach(([label, val, isNew, kind], i) => {
            const dim = i >= 2;
            panel.add(makeText(this, lx, y, label, { size: Math.round((dim ? 24 : 30) * k), color: dim ? UI.dim : UI.text, origin: [0, 0.5], bold: !dim }));
            const v = makeText(this, rx, y, val, { size: Math.round((dim ? 24 : 34) * k), color: dim ? UI.dim : UI.accent, origin: [1, 0.5] });
            panel.add(v);
            if (kind && animate) counters.push({ v, kind, final: val });
            if (isNew) {
                const tag = makeText(this, rx - v.width - 18 * k, y, 'NEW BEST', { size: Math.round(16 * k), color: '#1a0e04', stroke: '#f0a040', strokeW: 0, spacing: 2, shadow: false, origin: [1, 0.5] });
                const tb = this.add.rectangle(tag.x - tag.width / 2, y, tag.width + 16 * k, tag.height + 6 * k, UI.accentN).setOrigin(0.5);
                tb.x = tag.x - tag.width / 2;
                panel.add([tb, tag]);
                this.tweens.add({ targets: [tb, tag], alpha: 0.6, duration: 600, yoyo: true, repeat: -1, delay: 1200 });
            }
            if (i === 1) {
                const g = this.add.graphics();
                g.lineStyle(2, UI.border, 0.7).lineBetween(lx, y + rowH / 2, rx, y + rowH / 2);
                panel.add(g);
            }
            y += rowH;
        });
        // count-up for time & kills
        for (const c of counters) {
            const o = { n: 0 };
            const target = c.kind === 'time' ? time : kills;
            this.tweens.add({
                targets: o, n: target, duration: 1200, delay: 900, ease: 'Cubic.easeOut',
                onUpdate: () => c.v.setText(c.kind === 'time' ? fmtTime(o.n) : String(Math.round(o.n))),
                onComplete: () => c.v.setText(c.final)
            });
            c.v.setText(c.kind === 'time' ? '0:00' : '0');
        }

        // skull / sun emblem above the panel corner
        const emblem = this.add.image(W / 2, py - ph / 2, uiTex(this, victory ? 'icon_sun' : 'icon_skull')).setScale((victory ? 1.6 : 2) * k);
        if (!victory) this.tweens.add({ targets: emblem, angle: { from: -4, to: 4 }, duration: 1800, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });

        // ---- buttons ----
        const by = Math.min(H - ins.bottom - bh / 2 - 6 * k, py + ph / 2 + 30 * k + bh / 2);
        const bw = Math.round(300 * k), gap = Math.round(30 * k);
        const b1 = new Button(this, W / 2 - bw / 2 - gap / 2, by, 'PLAY AGAIN', { width: bw, height: bh, accent: true, onClick: () => this.go(SCENES.GAME) });
        const b2 = new Button(this, W / 2 + bw / 2 + gap / 2, by, 'MAIN MENU', { width: bw, height: bh, onClick: () => this.go(SCENES.MENU) });

        if (animate) {
            title.setAlpha(0).setScale(1.15);
            this.tweens.add({ targets: title, alpha: 1, scale: 1, duration: 1200, ease: 'Cubic.easeOut', delay: 200 });
            subT.setAlpha(0);
            this.tweens.add({ targets: subT, alpha: 1, duration: 900, delay: 900 });
            for (const [o, d] of [[panel, 700], [emblem, 800], [b1, 1300], [b2, 1400]]) {
                o.setAlpha(0); const y0 = o.y; o.y += 24;
                this.tweens.add({ targets: o, alpha: 1, y: y0, duration: 600, delay: d, ease: 'Cubic.easeOut' });
            }
        }
        if (victory && this.bd.sunParts) { // sun rises behind the village
            for (const s of this.bd.sunParts) { const y0 = s.y; if (animate) { s.y += H * 0.18; this.tweens.add({ targets: s, y: y0, duration: 5000, ease: 'Sine.easeOut' }); } }
        }
    }

    update(time, delta) { if (this.bd) this.bd.update(time, delta); }

    go(key) {
        if (this.leaving) return;
        this.leaving = true;
        try { AudioManager.stopMusic(500); } catch (e) { /* optional */ }
        this.cameras.main.fadeOut(400, 0, 0, 0);
        this.cameras.main.once('camerafadeoutcomplete', () => this.scene.start(key));
    }
}

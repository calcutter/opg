import Phaser from 'phaser';
import { SCENES } from '../game/constants.js';
import { AudioManager } from '../audio/AudioManager.js';
import { addPanel } from '../ui/Panel.js';
import { Button } from '../ui/Button.js';
import { makeText, uiK, safeInsets, UI, FONT_TITLE, onResize } from '../ui/theme.js';

// Pause overlay. Launched by Game (which pauses itself + HUD). data: { seed? }
export class Pause extends Phaser.Scene {
    constructor() { super(SCENES.PAUSE); }

    init(data) {
        this.seed = data && data.seed !== undefined ? data.seed : this.scene.get(SCENES.GAME)?.seed;
        this.modal = false;
        this.leaving = false;
    }

    create() {
        this.scene.bringToTop();
        this.input.setDefaultCursor('default');
        this.readyAt = this.time.now + 200; // ignore the key press that opened us
        this.build(true);
        onResize(this, () => this.build(false));
        const kb = this.input.keyboard;
        if (kb) {
            const resume = () => { if (!this.modal && this.time.now > this.readyAt) this.resumeGame(); };
            kb.on('keydown-ESC', resume);
            kb.on('keydown-P', resume);
        }
        const onClosed = () => this.time.delayedCall(80, () => { this.modal = false; this.readyAt = this.time.now + 100; });
        this.events.on('settings-closed', onClosed);
        this.events.once('shutdown', () => this.events.off('settings-closed', onClosed));
    }

    build(animate) {
        this.tweens.killAll();
        this.children.removeAll(true);
        const W = this.scale.width, H = this.scale.height;
        const k = uiK(this);
        const ins = safeInsets(this);
        this.dim = this.add.rectangle(0, 0, W, H, 0x04050a, 0.66).setOrigin(0).setInteractive();

        const bw = Math.round(360 * k), bh = Math.round(80 * k), gap = Math.round(18 * k);
        const pw = Math.min(W - ins.left - ins.right, bw + 140 * k);
        const ph = Math.min(H - ins.top - ins.bottom, 150 * k + 3 * bh + 2 * gap + 50 * k);
        const root = this.root = this.add.container(W / 2, H / 2);
        root.add(addPanel(this, 0, 0, pw, ph, 'panel'));
        const top = -ph / 2;
        root.add(makeText(this, 0, top + 70 * k, 'PAUSED', {
            size: Math.round(64 * k), font: FONT_TITLE, spacing: 12, color: UI.text,
            shadow: { x: 0, y: 0, blur: 22, color: 'rgba(240,140,40,0.6)' }
        }));
        if (this.seed !== undefined && this.seed !== null) {
            root.add(makeText(this, 0, top + 122 * k, `Night #${this.seed}`, { size: Math.round(20 * k), color: UI.dim, bold: false, spacing: 2 }));
        }
        let y = top + 150 * k + bh / 2 + 10 * k;
        const items = [
            ['RESUME', () => this.resumeGame(), true],
            ['SETTINGS', () => this.openSettings()],
            ['QUIT TO MENU', () => this.quitToMenu()]
        ];
        for (const [label, fn, accent] of items) {
            root.add(new Button(this, 0, y, label, { width: bw, height: bh, onClick: fn, accent }));
            y += bh + gap;
        }
        if (animate) {
            this.dim.setAlpha(0);
            this.tweens.add({ targets: this.dim, alpha: 1, duration: 160 });
            root.setScale(0.9).setAlpha(0);
            this.tweens.add({ targets: root, scale: 1, alpha: 1, duration: 220, ease: 'Back.easeOut' });
        }
    }

    resumeGame() {
        if (this.leaving || this.modal) return;
        this.leaving = true;
        this.scene.resume(SCENES.GAME);
        this.scene.resume(SCENES.HUD);
        this.scene.stop();
    }

    openSettings() {
        if (this.modal || this.leaving) return;
        this.modal = true;
        this.input.enabled = false;
        this.scene.launch(SCENES.SETTINGS, { returnTo: SCENES.PAUSE });
    }

    quitToMenu() {
        if (this.leaving || this.modal) return;
        this.leaving = true;
        try { AudioManager.stopMusic(300); } catch (e) { /* optional */ }
        this.scene.stop(SCENES.HUD);
        this.scene.stop(SCENES.GAME);
        this.scene.start(SCENES.MENU);
    }
}

import Phaser from 'phaser';
import { SCENES } from '../game/constants.js';
import { canFullscreen, isElectron } from '../game/platform.js';
import { getSettings, updateSettings, applyFullscreen } from '../game/settings.js';
import { AudioManager } from '../audio/AudioManager.js';
import { addPanel } from '../ui/Panel.js';
import { Button } from '../ui/Button.js';
import { Slider } from '../ui/Slider.js';
import { Toggle } from '../ui/Toggle.js';
import { makeText, uiK, safeInsets, UI, FONT_TITLE, sfx, onResize } from '../ui/theme.js';

// Overlay scene. Launch with: this.scene.launch(SCENES.SETTINGS, { returnTo: 'Menu' | 'Pause' }).
// The caller disables its own input; on close this scene re-enables it, wakes/resumes the caller,
// emits 'settings-closed' on the caller's scene events, then stops itself.
export class Settings extends Phaser.Scene {
    constructor() { super(SCENES.SETTINGS); }

    init(data) {
        this.returnTo = (data && data.returnTo) || SCENES.MENU;
        this.closing = false;
    }

    create() {
        this.scene.bringToTop();
        this.input.setDefaultCursor('default');
        this.build(true);
        onResize(this, () => this.build(false));
        const kb = this.input.keyboard;
        if (kb) kb.on('keydown-ESC', () => this.close());
        // Keep the display toggle in sync if the user leaves browser fullscreen with Esc.
        const sync = () => { if (this.displayToggle && !isElectron) this.displayToggle.setIndex(this.scale.isFullscreen ? 0 : 1); };
        this.scale.on('enterfullscreen', sync); this.scale.on('leavefullscreen', sync);
        this.events.once('shutdown', () => { this.scale.off('enterfullscreen', sync); this.scale.off('leavefullscreen', sync); });
    }

    build(animate) {
        this.tweens.killAll();
        this.children.removeAll(true);
        const W = this.scale.width, H = this.scale.height;
        const k = uiK(this);
        const ins = safeInsets(this);
        const s = getSettings(this.game);

        // dim + input blocker
        this.dim = this.add.rectangle(0, 0, W, H, 0x000000, 0.62).setOrigin(0).setInteractive();

        const rowH = Math.round(96 * k);
        const showDisplay = canFullscreen;
        const rows = 2 + (showDisplay ? 1 : 0);
        let pw = Math.min(W - ins.left - ins.right, Math.round(860 * k));
        const headH = 120 * k, footH = 130 * k;
        let ph = Math.min(H - ins.top - ins.bottom, headH + rows * rowH + footH);
        const root = this.root = this.add.container(W / 2, H / 2);
        root.add(addPanel(this, 0, 0, pw, ph, 'panel'));
        const top = -ph / 2;
        root.add(makeText(this, 0, top + 62 * k, 'SETTINGS', { size: Math.round(50 * k), font: FONT_TITLE, color: UI.accent, spacing: 8 }));
        const g = this.add.graphics();
        g.lineStyle(2, UI.border, 0.8).lineBetween(-pw / 2 + 50 * k, top + 108 * k, pw / 2 - 50 * k, top + 108 * k);
        root.add(g);

        const inner = pw - 110 * k;
        let y = top + headH + rowH / 2;
        let lastClick = 0;
        const sfxSlider = new Slider(this, 0, y, {
            width: inner, k, label: 'Sound FX', value: s.sfxVolume,
            onChange: (v) => {
                updateSettings(this.game, { sfxVolume: v });
                try { AudioManager.setSfxVolume(v); } catch (e) { /* optional */ }
                const now = this.time.now;
                if (now - lastClick > 90) { lastClick = now; sfx('sfx_ui_click'); }
            },
            onRelease: () => sfx('sfx_ui_click')
        });
        root.add(sfxSlider);
        y += rowH;
        const musSlider = new Slider(this, 0, y, {
            width: inner, k, label: 'Music', value: s.musicVolume,
            onChange: (v) => {
                updateSettings(this.game, { musicVolume: v });
                try { AudioManager.setMusicVolume(v); } catch (e) { /* optional */ }
            }
        });
        root.add(musSlider);
        y += rowH;
        this.displayToggle = null;
        if (showDisplay) {
            root.add(makeText(this, -inner / 2, y, 'Display', { size: Math.round(30 * k), origin: [0, 0.5] }));
            const fsOn = isElectron ? !!s.fullscreen : this.scale.isFullscreen;
            const segW = Math.round(210 * k);
            this.displayToggle = new Toggle(this, inner / 2 - segW - 5 * k, y, {
                options: ['Fullscreen', 'Windowed'], index: fsOn ? 0 : 1, segW, h: Math.round(64 * k), k,
                onChange: (i) => {
                    const on = i === 0;
                    updateSettings(this.game, { fullscreen: on });
                    applyFullscreen(this.game, on); // inside pointerup → allowed by browsers
                }
            });
            root.add(this.displayToggle);
            y += rowH;
        }
        const back = new Button(this, 0, ph / 2 - footH / 2 - 4 * k, 'BACK', { width: Math.round(280 * k), height: Math.round(76 * k), onClick: () => this.close() });
        root.add(back);
        root.add(makeText(this, pw / 2 - 30 * k, ph / 2 - 28 * k, 'Esc', { size: Math.round(20 * k), color: UI.dim, bold: false, origin: [1, 0.5] }).setVisible(!!this.input.keyboard && k === 1));

        if (animate) {
            this.dim.setAlpha(0);
            this.tweens.add({ targets: this.dim, alpha: 1, duration: 180 });
            root.setScale(0.92).setAlpha(0);
            this.tweens.add({ targets: root, scale: 1, alpha: 1, duration: 220, ease: 'Back.easeOut' });
        }
    }

    close() {
        if (this.closing) return;
        this.closing = true;
        this.tweens.add({ targets: this.root, scale: 0.94, alpha: 0, duration: 140 });
        this.tweens.add({
            targets: this.dim, alpha: 0, duration: 160, onComplete: () => {
                const key = this.returnTo;
                const sp = this.scene;
                const caller = sp.get(key);
                if (caller) {
                    if (sp.isSleeping(key)) sp.wake(key);
                    else if (sp.isPaused(key)) sp.resume(key);
                    caller.input.enabled = true;
                    caller.events.emit('settings-closed');
                }
                sp.stop();
            }
        });
    }
}

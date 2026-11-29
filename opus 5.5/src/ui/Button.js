// Folk-horror button: wood/iron plate + serif label, hover/press states with scale tween and UI sfx.
import Phaser from 'phaser';
import { addPanel, setPanelVariant } from './Panel.js';
import { makeText, fitText, FONT_TITLE, UI, sfx } from './theme.js';

export class Button extends Phaser.GameObjects.Container {
    /**
     * @param {Phaser.Scene} scene
     * @param {number} x centre x
     * @param {number} y centre y
     * @param {string} label
     * @param {{width?:number,height?:number,fontSize?:number,onClick?:Function,accent?:boolean,icon?:string,iconScale?:number}} opts
     */
    constructor(scene, x, y, label, opts = {}) {
        super(scene, x, y);
        const w = this.w = opts.width || 360;
        const h = this.h = opts.height || 84;
        this.onClick = opts.onClick || null;
        this.bg = addPanel(scene, 0, 0, w, h, 'button');
        const fs = opts.fontSize || Math.round(h * 0.42);
        this.label = makeText(scene, 0, 1, label, { size: fs, font: FONT_TITLE, color: opts.accent ? UI.accent : UI.text, spacing: Math.round(fs * 0.12) });
        this.baseColor = opts.accent ? UI.accent : UI.text;
        fitText(this.label, w - h * 1.1);
        this.add([this.bg, this.label]);
        if (opts.icon) {
            this.icon = scene.add.image(-w / 2 + h * 0.55, 0, opts.icon).setScale(opts.iconScale || 1);
            this.add(this.icon);
        }
        this.hit = scene.add.rectangle(0, 0, w, h, 0x000000, 0);
        this.add(this.hit);
        this.hit.setInteractive({ useHandCursor: true });
        this.hovered = false; this.pressed = false; this.enabled = true;
        this.hit.on('pointerover', () => this.setHover(true));
        this.hit.on('pointerout', () => { this.pressed = false; this.setHover(false); });
        this.hit.on('pointerdown', () => {
            if (!this.enabled) return;
            this.pressed = true;
            setPanelVariant(scene, this.bg, 'button_down');
            this.tweenScale(0.95, 70);
        });
        this.hit.on('pointerup', () => {
            if (!this.enabled || !this.pressed) return;
            this.pressed = false;
            this.setHover(this.hovered, true);
            this.click();
        });
        scene.add.existing(this);
    }

    click() {
        sfx('sfx_ui_click');
        this.tweenScale(1.08, 80, () => this.tweenScale(this.hovered ? 1.05 : 1, 120));
        if (this.onClick) this.onClick(this);
    }

    tweenScale(s, ms, done) {
        if (this._tw) this._tw.stop();
        this._tw = this.scene.tweens.add({ targets: this, scale: s, duration: ms, ease: 'Quad.easeOut', onComplete: done });
    }

    setHover(on, force) {
        if (!this.enabled) return;
        if (on === this.hovered && !force) return;
        const changed = on !== this.hovered;
        this.hovered = on;
        setPanelVariant(this.scene, this.bg, on ? 'button_hover' : 'button');
        this.label.setColor(on ? UI.accent : this.baseColor);
        if (changed) {
            this.tweenScale(on ? 1.05 : 1, 120);
            if (on) sfx('sfx_ui_hover', { volume: 0.6 });
        }
    }

    setLabel(t) { this.label.setText(t); return this; }

    setEnabled(on) {
        this.enabled = on;
        this.setAlpha(on ? 1 : 0.45);
        if (on) this.hit.setInteractive({ useHandCursor: true }); else this.hit.disableInteractive();
        return this;
    }
}

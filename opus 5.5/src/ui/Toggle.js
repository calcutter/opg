// Segmented choice control, e.g. [ Fullscreen | Windowed ].
import Phaser from 'phaser';
import { addPanel, setPanelVariant } from './Panel.js';
import { makeText, fitText, FONT_TITLE, UI, sfx } from './theme.js';

export class Toggle extends Phaser.GameObjects.Container {
    /**
     * @param {{options:string[], index:number, segW:number, h:number, k?:number, onChange?:(i:number)=>void}} o
     */
    constructor(scene, x, y, o) {
        super(scene, x, y);
        const k = o.k || 1;
        this.index = o.index || 0;
        this.onChange = o.onChange;
        this.segs = [];
        const n = o.options.length, sw = o.segW, gap = 10 * k;
        const total = n * sw + (n - 1) * gap;
        o.options.forEach((label, i) => {
            const cx = -total / 2 + sw / 2 + i * (sw + gap);
            const bg = addPanel(scene, cx, 0, sw, o.h, 'button');
            const t = makeText(scene, cx, 1, label, { size: Math.round(o.h * 0.4), font: FONT_TITLE, spacing: 2 });
            fitText(t, sw - o.h * 1.15);
            const hit = scene.add.rectangle(cx, 0, sw, o.h, 0, 0).setInteractive({ useHandCursor: true });
            const seg = { bg, t, hit, hover: false };
            hit.on('pointerover', () => { seg.hover = true; if (i !== this.index) sfx('sfx_ui_hover', { volume: 0.6 }); this.refresh(); });
            hit.on('pointerout', () => { seg.hover = false; this.refresh(); });
            hit.on('pointerup', () => {
                sfx('sfx_ui_click');
                scene.tweens.add({ targets: [bg, t], scale: 1.06, duration: 70, yoyo: true });
                if (i !== this.index) { this.index = i; this.refresh(); if (this.onChange) this.onChange(i); }
            });
            this.segs.push(seg);
            this.add([bg, t, hit]);
        });
        this.refresh();
        scene.add.existing(this);
    }

    setIndex(i) { this.index = i; this.refresh(); return this; }

    refresh() {
        this.segs.forEach((s, i) => {
            const sel = i === this.index;
            setPanelVariant(this.scene, s.bg, sel ? 'button_hover' : (s.hover ? 'button' : 'button_down'));
            s.t.setColor(sel ? UI.accent : (s.hover ? UI.text : UI.dim));
        });
    }
}

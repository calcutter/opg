// Horizontal 0..1 slider: brass track, torch-orange fill, iron knob. Drag anywhere on the row.
import Phaser from 'phaser';
import { canvas, roundRect, uiTex } from './uiTextures.js';
import { makeText, UI } from './theme.js';

function trackTex(scene, w, h, fill) {
    const key = `uifb_trk_${fill ? 'f' : 'b'}_${w}x${h}`;
    if (scene.textures.exists(key)) return key;
    const [c, g] = canvas(w, h);
    roundRect(g, 1, 1, w - 2, h - 2, (h - 2) / 2);
    if (fill) {
        const gr = g.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, '#ffd08a'); gr.addColorStop(0.45, '#f0a040'); gr.addColorStop(1, '#a05a18');
        g.fillStyle = gr; g.fill();
    } else {
        const gr = g.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, '#050506'); gr.addColorStop(1, '#25221e');
        g.fillStyle = gr; g.fill();
        g.strokeStyle = '#6b5a3a'; g.lineWidth = 2; g.stroke();
    }
    scene.textures.addCanvas(key, c);
    return key;
}

function knobTex(scene, d) {
    if (scene.textures.exists('ui_slider_knob')) return 'ui_slider_knob';
    const key = `uifb_knob_${d}`;
    if (scene.textures.exists(key)) return key;
    const [c, g] = canvas(d, d);
    const r = d / 2 - 2;
    let gr = g.createRadialGradient(d * 0.4, d * 0.35, 1, d / 2, d / 2, r);
    gr.addColorStop(0, '#e8d8b0'); gr.addColorStop(0.35, '#8a7650'); gr.addColorStop(1, '#2a2218');
    g.fillStyle = gr; g.beginPath(); g.arc(d / 2, d / 2, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#0a0807'; g.lineWidth = 2; g.stroke();
    gr = g.createRadialGradient(d / 2, d / 2, 0, d / 2, d / 2, r * 0.35);
    gr.addColorStop(0, '#f0a040'); gr.addColorStop(1, 'rgba(240,160,64,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(d / 2, d / 2, r * 0.35, 0, Math.PI * 2); g.fill();
    scene.textures.addCanvas(key, c);
    return key;
}

export class Slider extends Phaser.GameObjects.Container {
    /**
     * Row layout: [label .......... track ......... 80 %]
     * @param {{width:number, label:string, value:number, onChange?:(v:number)=>void, onRelease?:(v:number)=>void, k?:number, labelW?:number}} o
     */
    constructor(scene, x, y, o) {
        super(scene, x, y);
        const k = o.k || 1;
        const W = o.width;
        const labelW = o.labelW ?? Math.round(230 * k);
        const valW = Math.round(110 * k);
        const tw = this.tw = Math.round(W - labelW - valW - 30 * k);
        const th = Math.round(18 * k);
        this.tx = -W / 2 + labelW + 15 * k; // track left (local)
        this.value = Phaser.Math.Clamp(o.value ?? 0.5, 0, 1);
        this.onChange = o.onChange; this.onRelease = o.onRelease;

        this.labelText = makeText(scene, -W / 2, 0, o.label, { size: 30 * k, origin: [0, 0.5] });
        this.track = scene.add.image(this.tx, 0, trackTex(scene, tw, th, false)).setOrigin(0, 0.5);
        this.fill = scene.add.image(this.tx, 0, trackTex(scene, tw, th, true)).setOrigin(0, 0.5);
        const kd = Math.round(44 * k);
        this.knob = scene.add.image(this.tx, 0, knobTex(scene, kd)).setDisplaySize(kd, kd);
        this.kScale = this.knob.scaleX;
        this.glow = scene.add.image(this.tx, 0, uiTex(scene, 'light_radial')).setTint(UI.accentN).setAlpha(0).setScale(kd / 140).setBlendMode(Phaser.BlendModes.ADD);
        this.valText = makeText(scene, W / 2, 0, '', { size: 30 * k, origin: [1, 0.5], color: UI.accent });
        this.add([this.labelText, this.track, this.fill, this.glow, this.knob, this.valText]);

        this.hit = scene.add.rectangle(this.tx + tw / 2, 0, tw + kd, Math.max(kd + 20, 64 * k), 0, 0);
        this.add(this.hit);
        this.hit.setInteractive({ useHandCursor: true });
        this.dragId = -1;
        this._v = new Phaser.Math.Vector2();
        this.hit.on('pointerdown', (p) => { this.dragId = p.id; this.setFromPointer(p); this.focus(true); });
        this.hit.on('pointerover', () => this.focus(true));
        this.hit.on('pointerout', () => { if (this.dragId < 0) this.focus(false); });
        this._move = (p) => { if (p.id === this.dragId && p.isDown) this.setFromPointer(p); };
        this._up = (p) => {
            if (p.id !== this.dragId) return;
            this.dragId = -1; this.focus(false);
            if (this.onRelease) this.onRelease(this.value);
        };
        scene.input.on('pointermove', this._move);
        scene.input.on('pointerup', this._up);
        scene.input.on('pointerupoutside', this._up);
        this.once('destroy', () => {
            scene.input.off('pointermove', this._move);
            scene.input.off('pointerup', this._up);
            scene.input.off('pointerupoutside', this._up);
        });
        this.refresh();
        scene.add.existing(this);
    }

    focus(on) {
        this.scene.tweens.add({ targets: this.glow, alpha: on ? 0.55 : 0, duration: 120 });
        this.scene.tweens.add({ targets: this.knob, scale: this.kScale * (on ? 1.15 : 1), duration: 120 });
    }

    setFromPointer(p) {
        const m = this.getWorldTransformMatrix();
        m.applyInverse(p.x, p.y, this._v);
        const v = Phaser.Math.Clamp((this._v.x - this.tx) / this.tw, 0, 1);
        const snapped = Math.round(v * 100) / 100;
        if (snapped !== this.value) {
            this.value = snapped;
            this.refresh();
            if (this.onChange) this.onChange(this.value);
        }
    }

    setValue(v) { this.value = Phaser.Math.Clamp(v, 0, 1); this.refresh(); return this; }

    refresh() {
        const x = this.tx + this.tw * this.value;
        this.knob.x = x; this.glow.x = x;
        this.fill.setCrop(0, 0, Math.max(1, this.tw * this.value), this.fill.height);
        this.fill.setVisible(this.value > 0.001);
        this.valText.setText(`${Math.round(this.value * 100)} %`);
    }
}

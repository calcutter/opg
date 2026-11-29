// Dynamic, multi-touch-safe virtual joystick (rendered by the HUD scene in touch mode).
// The base appears where the thumb lands inside the joystick's zone; when idle a faint "ghost"
// is shown at the rest position. Output (normalised, dead-zone applied) is in `state`.
import Phaser from 'phaser';
import { uiTex } from '../ui/uiTextures.js';

export class VirtualJoystick {
    /**
     * @param {Phaser.Scene} scene
     * @param {{
     *   zone:(x:number,y:number)=>boolean,  // does a touch starting at (x,y) belong to this stick?
     *   rest:{x:number,y:number},          // ghost position when idle
     *   radius?:number,                    // max knob travel in px (default 90)
     *   deadZone?:number,                  // 0..1 (default 0.12)
     *   follow?:boolean,                   // drag the base along when the thumb overshoots (move stick)
     *   bounds?:{left:number,right:number,top:number,bottom:number}, // clamp area for the base centre
     *   depth?:number, tint?:number
     * }} o
     */
    constructor(scene, o) {
        this.scene = scene;
        this.zone = o.zone;
        this.rest = { x: o.rest.x, y: o.rest.y };
        this.radius = o.radius || 90;
        this.deadZone = o.deadZone ?? 0.12;
        this.follow = !!o.follow;
        this.bounds = o.bounds || null;
        this.state = { x: 0, y: 0, active: false, mag: 0, angle: 0 };
        this.pointerId = -1;
        this.cx = this.rest.x; this.cy = this.rest.y;
        const d = o.depth ?? 50;
        const baseSize = this.radius * 2.3;
        this.base = scene.add.image(this.cx, this.cy, uiTex(scene, 'joystick_base')).setDepth(d);
        this.base.setScale(baseSize / this.base.width);
        this.knob = scene.add.image(this.cx, this.cy, uiTex(scene, 'joystick_knob')).setDepth(d + 1);
        this.knob.setScale(this.radius * 1.05 / this.knob.width);
        if (o.tint) { this.base.setTint(o.tint); }
        this.ghostAlpha = 0.3; this.activeAlpha = 0.8;
        this.base.setAlpha(this.ghostAlpha); this.knob.setAlpha(this.ghostAlpha);

        this._down = (p) => this.onDown(p);
        this._move = (p) => this.onMove(p);
        this._up = (p) => this.onUp(p);
        scene.input.on('pointerdown', this._down);
        scene.input.on('pointermove', this._move);
        scene.input.on('pointerup', this._up);
        scene.input.on('pointerupoutside', this._up);
    }

    onDown(p) {
        if (this.pointerId !== -1 || !this.enabled()) return;
        if (!this.zone(p.x, p.y)) return;
        this.pointerId = p.id;
        let x = p.x, y = p.y;
        if (this.bounds) { x = Phaser.Math.Clamp(x, this.bounds.left, this.bounds.right); y = Phaser.Math.Clamp(y, this.bounds.top, this.bounds.bottom); }
        this.cx = x; this.cy = y;
        this.base.setPosition(x, y); this.knob.setPosition(x, y);
        this.scene.tweens.killTweensOf([this.base, this.knob]);
        this.base.setAlpha(this.activeAlpha); this.knob.setAlpha(1);
        this.state.active = true;
        this.update(p.x, p.y);
    }

    onMove(p) {
        if (p.id !== this.pointerId) return;
        if (!p.isDown) { this.release(); return; }
        this.update(p.x, p.y);
    }

    onUp(p) {
        if (p.id !== this.pointerId) return;
        this.release();
    }

    update(px, py) {
        let dx = px - this.cx, dy = py - this.cy;
        let dist = Math.sqrt(dx * dx + dy * dy);
        const R = this.radius;
        if (dist > R) {
            if (this.follow) { // drag base toward the thumb
                const over = dist - R;
                this.cx += (dx / dist) * over; this.cy += (dy / dist) * over;
                if (this.bounds) {
                    this.cx = Phaser.Math.Clamp(this.cx, this.bounds.left, this.bounds.right);
                    this.cy = Phaser.Math.Clamp(this.cy, this.bounds.top, this.bounds.bottom);
                }
                this.base.setPosition(this.cx, this.cy);
                dx = px - this.cx; dy = py - this.cy; dist = Math.sqrt(dx * dx + dy * dy);
            }
            if (dist > R) { dx = (dx / dist) * R; dy = (dy / dist) * R; dist = R; }
        }
        this.knob.setPosition(this.cx + dx, this.cy + dy);
        const m = dist / R;
        const s = this.state;
        if (m < this.deadZone) { s.x = 0; s.y = 0; s.mag = 0; }
        else {
            const k = (m - this.deadZone) / (1 - this.deadZone); // rescale so output starts at 0 past the dead zone
            s.x = (dx / dist) * k; s.y = (dy / dist) * k; s.mag = k;
            s.angle = Math.atan2(dy, dx);
        }
    }

    release() {
        this.pointerId = -1;
        const s = this.state;
        s.x = 0; s.y = 0; s.mag = 0; s.active = false;
        this.cx = this.rest.x; this.cy = this.rest.y;
        this.scene.tweens.killTweensOf([this.base, this.knob]);
        this.knob.setPosition(this.base.x, this.base.y);
        this.scene.tweens.add({ targets: [this.base, this.knob], x: this.rest.x, y: this.rest.y, alpha: this.ghostAlpha, duration: 180, ease: 'Quad.easeOut' });
    }

    /** Release without animation (e.g. on pause/resize). */
    reset() {
        this.pointerId = -1;
        const s = this.state;
        s.x = 0; s.y = 0; s.mag = 0; s.active = false;
        this.cx = this.rest.x; this.cy = this.rest.y;
        this.scene.tweens.killTweensOf([this.base, this.knob]);
        this.base.setPosition(this.cx, this.cy).setAlpha(this.ghostAlpha);
        this.knob.setPosition(this.cx, this.cy).setAlpha(this.ghostAlpha);
    }

    setRest(x, y, bounds) {
        this.rest.x = x; this.rest.y = y;
        if (bounds) this.bounds = bounds;
        if (this.pointerId === -1) this.reset();
    }

    enabled() { return this.base.visible; }

    setVisible(v) {
        if (!v) this.reset();
        this.base.setVisible(v); this.knob.setVisible(v);
        return this;
    }

    destroy() {
        const i = this.scene.input;
        i.off('pointerdown', this._down); i.off('pointermove', this._move);
        i.off('pointerup', this._up); i.off('pointerupoutside', this._up);
        this.base.destroy(); this.knob.destroy();
    }
}

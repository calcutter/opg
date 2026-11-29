// Unified input: keyboard + mouse, touch twin-stick (via HUD registry object) and gamepad.
// state = { moveX, moveY (normalised, |v|<=1), aimAngle, firing, aimActive, mode: 'mouse'|'touch'|'pad' }
import Phaser from 'phaser';
import { REG } from '../game/constants.js';
import { isTouch } from '../game/platform.js';

const AUTO_AIM_RANGE = 380;
const FIRE_DEADZONE = 0.35;
const PAD_DEAD = 0.22;

export class Controls {
    /**
     * @param {Phaser.Scene} scene
     * @param {{ getOrigin: () => {x:number,y:number}, findNearestEnemy?: (x,y,r) => ({x,y}|null) }} opts
     */
    constructor(scene, opts) {
        this.scene = scene;
        this.opts = opts;
        this.state = { moveX: 0, moveY: 0, aimAngle: 0, firing: false, aimActive: false, mode: isTouch ? 'touch' : 'mouse' };
        this._switch = [];
        this._pause = [];
        this._tmp = new Phaser.Math.Vector2();
        this._mouseMoved = false;
        this._padPrev = [];
        this._autoAimT = 0;
        this._autoTarget = null;

        const kb = scene.input.keyboard;
        this.keys = kb ? kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SPACE', false) : null;
        if (kb) {
            const on = (ev, fn) => kb.on(ev, (e) => { if (!e.repeat) fn(); });
            on('keydown-ONE', () => this._emitSwitch(0));
            on('keydown-TWO', () => this._emitSwitch(1));
            on('keydown-THREE', () => this._emitSwitch(2));
            on('keydown-NUMPAD_ONE', () => this._emitSwitch(0));
            on('keydown-NUMPAD_TWO', () => this._emitSwitch(1));
            on('keydown-NUMPAD_THREE', () => this._emitSwitch(2));
            on('keydown-Q', () => this._emitSwitch('next'));
            on('keydown-E', () => this._emitSwitch('next'));
            on('keydown-ESC', () => this._emitPause());
            on('keydown-P', () => this._emitPause());
            kb.on('keydown', () => { if (this.state.mode === 'touch' && !isTouch) this.state.mode = 'mouse'; });
        }
        this._wheelAcc = 0;
        this._wheelT = 0;
        scene.input.on('wheel', (p, objs, dx, dy) => {
            const now = scene.time.now;
            if (now - this._wheelT < 140) return;
            this._wheelT = now;
            this._emitSwitch(dy > 0 ? 'next' : 'prev');
        });
        scene.input.on('pointermove', (p) => { if (!p.wasTouch) { this._mouseMoved = true; if (!isTouch) this.state.mode = 'mouse'; } });
        scene.input.on('pointerdown', (p) => { if (!p.wasTouch && !isTouch) this.state.mode = 'mouse'; });
        // Clear stuck keys when the scene resumes from pause
        this._onResume = () => { try { kb && kb.resetKeys(); } catch (e) { /* ignore */ } };
        scene.events.on(Phaser.Scenes.Events.RESUME, this._onResume);
    }

    onSwitch(fn) { this._switch.push(fn); return this; }
    onPause(fn) { this._pause.push(fn); return this; }
    _emitSwitch(v) { for (const f of this._switch) f(v); }
    _emitPause() { for (const f of this._pause) f(); }

    update(time, delta) {
        const s = this.state;
        const o = this.opts.getOrigin();
        let mx = 0, my = 0, firing = false, aimSet = false;
        const k = this.keys;
        if (k) {
            if (k.A.isDown || k.LEFT.isDown) mx -= 1;
            if (k.D.isDown || k.RIGHT.isDown) mx += 1;
            if (k.W.isDown || k.UP.isDown) my -= 1;
            if (k.S.isDown || k.DOWN.isDown) my += 1;
            if (k.SPACE.isDown) firing = true;
        }

        // Mouse
        const mp = this.scene.input.mousePointer;
        if (mp && s.mode === 'mouse') {
            const cam = this.scene.cameras.main;
            const wp = mp.positionToCamera(cam, this._tmp);
            if (this._mouseMoved || mp.isDown) {
                s.aimAngle = Math.atan2(wp.y - o.y, wp.x - o.x);
                aimSet = true;
            }
            this.aimWorldX = wp.x; this.aimWorldY = wp.y;
            if (mp.isDown && !mp.wasTouch && mp.leftButtonDown()) firing = true;
        }

        // Touch (HUD virtual sticks)
        const t = this.scene.game.registry.get(REG.TOUCH);
        let touchAim = false;
        if (t) {
            if (t.move && t.move.active) {
                s.mode = 'touch';
                mx = t.move.x; my = t.move.y;
            }
            if (t.aim && t.aim.active) {
                s.mode = 'touch';
                const mag = t.aim.mag != null ? t.aim.mag : Math.hypot(t.aim.x, t.aim.y);
                if (mag > 0.08) { s.aimAngle = Math.atan2(t.aim.y, t.aim.x); aimSet = true; touchAim = true; }
                if (mag > FIRE_DEADZONE) firing = true;
            }
            if (t.weaponPressed) { t.weaponPressed = false; this._emitSwitch('next'); }
            if (t.pausePressed) { t.pausePressed = false; this._emitPause(); }
        }

        // Gamepad (raw browser API; optional)
        const pad = this._pollPad();
        if (pad) {
            const ax = pad.axes;
            const lx = ax[0] || 0, ly = ax[1] || 0, rx = ax[2] || 0, ry = ax[3] || 0;
            if (Math.hypot(lx, ly) > PAD_DEAD) { mx = lx; my = ly; s.mode = 'pad'; }
            const rm = Math.hypot(rx, ry);
            if (rm > PAD_DEAD) { s.aimAngle = Math.atan2(ry, rx); aimSet = true; s.mode = 'pad'; touchAim = true; }
            const b = pad.buttons;
            const pressed = (i) => b[i] && (b[i].pressed || b[i].value > 0.5);
            if (pressed(7) || pressed(6) || pressed(0) || rm > 0.75) firing = true;
            const edge = (i) => { const p = pressed(i), was = this._padPrev[i]; this._padPrev[i] = p; return p && !was; };
            if (edge(5) || edge(3)) this._emitSwitch('next');
            if (edge(4)) this._emitSwitch('prev');
            if (edge(9)) this._emitPause();
        }

        // Normalise movement
        const len = Math.hypot(mx, my);
        if (len > 1) { mx /= len; my /= len; }
        s.moveX = mx; s.moveY = my;

        // Touch / pad auto-aim when the aim stick is idle (aims the facing; never fires)
        if ((s.mode === 'touch' || s.mode === 'pad') && !touchAim) {
            this._autoAimT -= delta;
            if (this._autoAimT <= 0 && this.opts.findNearestEnemy) {
                this._autoAimT = 120;
                this._autoTarget = this.opts.findNearestEnemy(o.x, o.y, AUTO_AIM_RANGE);
            }
            const tg = this._autoTarget;
            if (tg && tg.active !== false) {
                s.aimAngle = rotateToward(s.aimAngle, Math.atan2(tg.y - o.y, tg.x - o.x), 0.25);
                aimSet = true;
            } else if (len > 0.2) {
                s.aimAngle = rotateToward(s.aimAngle, Math.atan2(my, mx), 0.2);
                aimSet = true;
            }
        }
        s.aimActive = aimSet;
        s.firing = firing;
        return s;
    }

    _pollPad() {
        if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
        let pads;
        try { pads = navigator.getGamepads(); } catch (e) { return null; }
        if (!pads) return null;
        for (const p of pads) if (p && p.connected && p.axes && p.axes.length >= 2) return p;
        return null;
    }

    destroy() {
        this.scene.events.off(Phaser.Scenes.Events.RESUME, this._onResume);
        this._switch.length = 0;
        this._pause.length = 0;
    }
}

export function rotateToward(a, target, f) {
    let d = Phaser.Math.Angle.Wrap(target - a);
    return a + d * f;
}

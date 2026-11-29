// Pooled particle effects. One emitter per texture/layer is created once; every effect re-uses them by setting a
// shared parameter block (`this.P`) that the emitters' onEmit callbacks read synchronously while emitting.
// No per-call allocations. All coordinates are world space, angles in radians.
//
// Layers:
//  - ground (DEPTH.PARTICLES): dust, chunks (blood, bones, splinters, dirt, shells) — darkened by the lightmap.
//  - top (DEPTH.PARTICLES_TOP): muzzle smoke.
//  - emissive (DEPTH.LIGHTMAP + 100): sparks, flash cores, embers, sparkles — self-lit, drawn above the lightmap so
//    they glow in the dark (still below DEPTH.WORLD_UI).
import Phaser from 'phaser';
import { DEPTH } from '../game/constants.js';
import { texKey } from './fxTextures.js';

export const DEPTH_EMISSIVE = DEPTH.LIGHTMAP + 100;

const RAD2DEG = 180 / Math.PI;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

const TINT = {
    spark: [0xfff2b0, 0xffd060, 0xffb040, 0xffffff],
    muzzle: [0xfff6d0, 0xffe090, 0xffc060],
    smoke: [0x9a9aa0, 0x8a8c94, 0xb0b0b4],
    dust: [0x8a7a62, 0x7a6c58, 0x9c8c70],
    dustGrass: [0x6a7050, 0x7a7458, 0x5c6248],
    shell: [0xd8a840, 0xc89030, 0xe8c060],
    ichor: [0x4a6a1c, 0x5a2a18, 0x3c5418, 0x6a3020, 0x2e4012],
    bruteIchor: [0x5a1a14, 0x46581a, 0x3a1410, 0x6a2418],
    bone: [0xe8e2cc, 0xd8d0b8, 0xf4efe0, 0xc8bfa4],
    boneDust: [0xcfc8b4, 0xb8b0a0],
    wood: [0x8a5a30, 0x7a4c26, 0x9c6a3a, 0x6a4020, 0xb0804a],
    dirt: [0x5a4632, 0x4a3a28, 0x6a5440, 0x3c3022],
    ember: [0xffa040, 0xff7020, 0xffc060, 0xff5010],
    ash: [0x6a6a6e, 0x585858, 0x7c7a78, 0x4a4848],
    swing: [0xffffff, 0xdfe8ff]
};

class DragProcessor extends Phaser.GameObjects.Particles.ParticleProcessor {
    update(p, delta, step) {
        const d = p._drag;
        if (d) {
            const k = 1 - d * step;
            const f = k > 0 ? k : 0;
            p.velocityX *= f; p.velocityY *= f;
        }
    }
}

export class Particles {
    constructor(scene) {
        this.scene = scene;
        // Shared emission parameters (reset by _reset()).
        this.P = {};
        this._oneTint = [0xffffff];
        this._reset();

        const P = this.P;
        const self = this;
        const cfg = (extra) => Object.assign({
            emitting: false,
            frequency: -1,
            quantity: 1,
            // rotate is evaluated before angle in Particle.fire → choose the travel direction here
            rotate: {
                onEmit: (p) => {
                    let a;
                    if (P.ring > 0) a = P.a + (P.ringI++ / P.ring) * 360 + rnd(-4, 4);
                    else a = P.a + (Math.random() - 0.5) * P.spread;
                    p._ang = a;
                    p._spin = P.spin ? rnd(-P.spin, P.spin) : 0;
                    p._r0 = P.align ? a : Math.random() * 360;
                    return p._r0;
                },
                onUpdate: (p, k, t) => p._r0 + p._spin * t
            },
            angle: { onEmit: (p) => p._ang },
            speed: { onEmit: () => rnd(P.sMin, P.sMax) },
            lifespan: { onEmit: () => rnd(P.lMin, P.lMax) },
            scaleX: {
                onEmit: (p) => { p._s0 = rnd(P.scMin, P.scMax); p._s1 = p._s0 * P.scEnd; p._sy = P.scY; return p._s0; },
                onUpdate: (p, k, t) => p._s0 + (p._s1 - p._s0) * t
            },
            scaleY: {
                onEmit: (p) => p._s0 * p._sy,
                onUpdate: (p, k, t) => (p._s0 + (p._s1 - p._s0) * t) * p._sy
            },
            alpha: {
                onEmit: (p) => { p._al = P.alpha * rnd(0.75, 1); p._fade = P.fadeAt; p._fin = P.fadeIn; return P.fadeIn > 0 ? 0 : p._al; },
                onUpdate: (p, k, t) => {
                    if (t < p._fin) return p._al * (t / p._fin);
                    if (t < p._fade) return p._al;
                    return p._al * (1 - (t - p._fade) / (1 - p._fade));
                }
            },
            tint: { onEmit: () => pick(P.tints) },
            accelerationX: { onEmit: () => P.ax },
            accelerationY: { onEmit: () => P.ay },
            emitCallback: (p) => { p._drag = P.drag; },
            emitCallbackScope: self
        }, extra);

        const mk = (key, depth, max, blend) => {
            const e = scene.add.particles(0, 0, texKey(scene, key), cfg({ maxParticles: max, blendMode: blend || 'NORMAL' }));
            e.setDepth(depth);
            e.addParticleProcessor(new DragProcessor());
            return e;
        };
        const ADD = 'ADD';
        this.e = {
            spark: mk('particle_spark', DEPTH_EMISSIVE, 320, ADD),
            glow: mk('particle_dot', DEPTH_EMISSIVE, 320, ADD),
            flare: mk('particle_smoke', DEPTH_EMISSIVE, 40, ADD),
            smoke: mk('particle_smoke', DEPTH.PARTICLES_TOP, 160),
            dust: mk('particle_smoke', DEPTH.PARTICLES, 260),
            blood: mk('particle_blood', DEPTH.PARTICLES + 1, 320),
            bone: mk('particle_bone', DEPTH.PARTICLES + 1, 160),
            splinter: mk('particle_splinter', DEPTH.PARTICLES + 1, 260),
            dirt: mk('particle_dirt', DEPTH.PARTICLES + 1, 300)
        };
        this._emitters = Object.values(this.e);
        scene.events.once('shutdown', () => this.destroy());
        scene.events.once('destroy', () => this.destroy());
    }

    _reset() {
        const P = this.P;
        P.a = 0; P.spread = 360; P.ring = 0; P.ringI = 0;
        P.sMin = 40; P.sMax = 120; P.lMin = 300; P.lMax = 600;
        P.scMin = 1; P.scMax = 1; P.scEnd = 1; P.scY = 1;
        P.alpha = 1; P.fadeAt = 0.5; P.fadeIn = 0;
        P.tints = TINT.spark; P.ax = 0; P.ay = 0; P.drag = 0; P.spin = 0; P.align = false;
        return P;
    }

    _emit(name, x, y, n) {
        if (n > 0) this.e[name].emitParticleAt(x, y, n);
    }

    // ------------------------------------------------------------------ weapons

    muzzle(x, y, angle, big = false) {
        const deg = angle * RAD2DEG;
        let P = this._reset();
        // flash core: elongated soft flare along the barrel + round bloom at the muzzle
        P.a = deg; P.spread = 0; P.sMin = 0; P.sMax = 0; P.lMin = 45; P.lMax = 70;
        P.scMin = big ? 2.0 : 1.3; P.scMax = P.scMin * 1.1; P.scY = 0.42; P.scEnd = 0.7;
        P.tints = TINT.muzzle; P.align = true; P.fadeAt = 0.25;
        const off = big ? 22 : 15;
        this._emit('flare', x + Math.cos(angle) * off, y + Math.sin(angle) * off, 1);
        P.scMin = big ? 1.3 : 0.85; P.scMax = P.scMin * 1.1; P.scY = 1; P.scEnd = 1.4; P.lMin = 50; P.lMax = 80; P.alpha = big ? 0.9 : 0.75;
        this._emit('flare', x, y, 1);
        // sparks
        P = this._reset();
        P.a = deg; P.spread = big ? 50 : 26; P.sMin = 280; P.sMax = big ? 720 : 560; P.lMin = 60; P.lMax = big ? 200 : 140;
        P.scMin = 0.5; P.scMax = 1.0; P.scEnd = 0.3; P.scY = 0.8; P.drag = 6; P.align = true; P.tints = TINT.spark; P.fadeAt = 0.4;
        this._emit('spark', x, y, big ? 14 : 6);
        // smoke puff
        P = this._reset();
        P.a = deg; P.spread = big ? 50 : 30; P.sMin = 25; P.sMax = big ? 120 : 80; P.lMin = 450; P.lMax = big ? 1100 : 800;
        P.scMin = big ? 0.5 : 0.35; P.scMax = big ? 0.8 : 0.55; P.scEnd = big ? 3.2 : 2.6; P.alpha = big ? 0.32 : 0.22;
        P.tints = TINT.smoke; P.drag = 2.2; P.spin = 90; P.fadeAt = 0.15; P.fadeIn = 0.06;
        this._emit('smoke', x, y, big ? 6 : 2);
    }

    shellCasing(x, y, angle) {
        const P = this._reset();
        // eject to the right of the aim with a bit of backwards kick
        P.a = (angle + Math.PI * 0.5) * RAD2DEG - 15; P.spread = 40; P.sMin = 90; P.sMax = 170;
        P.lMin = 700; P.lMax = 1100; P.scMin = 0.55; P.scMax = 0.65; P.scY = 1.1;
        P.tints = TINT.shell; P.drag = 5; P.spin = 900; P.fadeAt = 0.75;
        this._emit('splinter', x, y, 1);
    }

    bulletImpact(x, y, angle) {
        const back = angle * RAD2DEG + 180;
        let P = this._reset();
        P.a = back; P.spread = 110; P.sMin = 120; P.sMax = 380; P.lMin = 70; P.lMax = 180;
        P.scMin = 0.35; P.scMax = 0.75; P.scEnd = 0.2; P.scY = 0.7; P.drag = 8; P.align = true; P.tints = TINT.spark; P.fadeAt = 0.35;
        this._emit('spark', x, y, 5);
        P = this._reset();
        P.a = back; P.spread = 140; P.sMin = 15; P.sMax = 60; P.lMin = 300; P.lMax = 600;
        P.scMin = 0.25; P.scMax = 0.45; P.scEnd = 2.0; P.alpha = 0.4; P.tints = TINT.dust; P.drag = 3; P.fadeAt = 0.2;
        this._emit('dust', x, y, 2);
        P.tints = TINT.dirt; P.sMin = 60; P.sMax = 160; P.lMin = 250; P.lMax = 450; P.scMin = 0.4; P.scMax = 0.7; P.scEnd = 0.8; P.alpha = 1; P.drag = 7; P.spin = 400; P.fadeAt = 0.6;
        this._emit('dirt', x, y, 2);
    }

    swingTrail(x, y, angle) {
        const P = this._reset();
        P.a = angle * RAD2DEG; P.spread = 60; P.sMin = 5; P.sMax = 40; P.lMin = 120; P.lMax = 260;
        P.scMin = 0.25; P.scMax = 0.55; P.scEnd = 0.2; P.alpha = 0.6; P.tints = TINT.swing; P.drag = 4; P.fadeAt = 0.3;
        this._emit('glow', x, y, 2);
    }

    // ------------------------------------------------------------------ enemies

    blood(x, y, angle, kind = 'zombie') {
        const deg = angle * RAD2DEG;
        let P = this._reset();
        if (kind === 'skeleton') {
            P.a = deg; P.spread = 80; P.sMin = 90; P.sMax = 260; P.lMin = 350; P.lMax = 700;
            P.scMin = 0.45; P.scMax = 0.85; P.tints = TINT.bone; P.drag = 6; P.spin = 720; P.fadeAt = 0.65;
            this._emit('bone', x, y, 3);
            P = this._reset();
            P.a = deg; P.spread = 100; P.sMin = 15; P.sMax = 70; P.lMin = 350; P.lMax = 700;
            P.scMin = 0.3; P.scMax = 0.5; P.scEnd = 2.0; P.alpha = 0.45; P.tints = TINT.boneDust; P.drag = 3; P.fadeAt = 0.2;
            this._emit('dust', x, y, 2);
            return;
        }
        const brute = kind === 'brute';
        P.a = deg; P.spread = brute ? 90 : 70; P.sMin = 80; P.sMax = brute ? 320 : 260; P.lMin = 300; P.lMax = 650;
        P.scMin = brute ? 0.5 : 0.35; P.scMax = brute ? 1.1 : 0.85; P.scEnd = 0.7; P.tints = brute ? TINT.bruteIchor : TINT.ichor;
        P.drag = 7; P.fadeAt = 0.6; P.alpha = 0.95;
        this._emit('blood', x, y, brute ? 9 : 6);
        // a few slow heavy drops that stay a bit longer
        P.sMin = 20; P.sMax = 70; P.lMin = 700; P.lMax = 1100; P.scMin = 0.5; P.scMax = 0.9; P.scEnd = 0.9; P.drag = 5; P.fadeAt = 0.7;
        this._emit('blood', x, y, 2);
    }

    death(x, y, kind = 'zombie') {
        const brute = kind === 'brute', skel = kind === 'skeleton';
        let P = this._reset();
        // bones fly in all directions
        P.spread = 360; P.sMin = 70; P.sMax = brute ? 340 : 280; P.lMin = 600; P.lMax = 1200;
        P.scMin = brute ? 0.8 : 0.6; P.scMax = brute ? 1.4 : 1.1; P.tints = TINT.bone; P.drag = 5; P.spin = 720; P.fadeAt = 0.7;
        this._emit('bone', x, y, skel ? 9 : brute ? 7 : 4);
        if (!skel) {
            P = this._reset();
            P.spread = 360; P.sMin = 60; P.sMax = brute ? 360 : 280; P.lMin = 450; P.lMax = 950;
            P.scMin = 0.45; P.scMax = brute ? 1.4 : 1.0; P.scEnd = 0.8; P.tints = brute ? TINT.bruteIchor : TINT.ichor; P.drag = 6; P.fadeAt = 0.65;
            this._emit('blood', x, y, brute ? 22 : 13);
        }
        P = this._reset();
        P.spread = 360; P.sMin = 20; P.sMax = 90; P.lMin = 500; P.lMax = 1000;
        P.scMin = 0.5; P.scMax = brute ? 1.2 : 0.9; P.scEnd = 2.4; P.alpha = 0.4; P.tints = skel ? TINT.boneDust : TINT.dust;
        P.drag = 2.5; P.spin = 60; P.fadeAt = 0.25; P.fadeIn = 0.05;
        this._emit('dust', x, y, brute ? 8 : 5);
    }

    /** Enemy rising from the ground. Call repeatedly (e.g. every ~80 ms) during the emerge. */
    dirt(x, y, intensity = 1) {
        let P = this._reset();
        P.spread = 360; P.sMin = 50 * intensity; P.sMax = 170 * intensity; P.lMin = 300; P.lMax = 600;
        P.scMin = 0.8; P.scMax = 1.6; P.scEnd = 0.8; P.tints = TINT.dirt; P.drag = 6; P.spin = 500; P.fadeAt = 0.6;
        this._emit('dirt', x + rnd(-10, 10), y + rnd(-6, 6), Math.max(1, Math.round(4 * intensity)));
        if (Math.random() < 0.6 * intensity + 0.2) {
            P = this._reset();
            P.spread = 360; P.sMin = 8; P.sMax = 40; P.lMin = 500; P.lMax = 900;
            P.scMin = 0.6; P.scMax = 1.0; P.scEnd = 2.2; P.alpha = 0.5; P.tints = TINT.dust; P.drag = 2; P.spin = 50; P.fadeAt = 0.2; P.fadeIn = 0.1;
            this._emit('dust', x + rnd(-14, 14), y + rnd(-8, 8), 1);
        }
    }

    /** Enemy burning away in the sunrise: grey ash + embers drifting up. */
    crumble(x, y) {
        let P = this._reset();
        P.a = -90; P.spread = 140; P.sMin = 10; P.sMax = 50; P.lMin = 900; P.lMax = 1700;
        P.scMin = 0.25; P.scMax = 0.55; P.scEnd = 1.8; P.alpha = 0.6; P.tints = TINT.ash; P.ay = -40; P.drag = 1.2; P.spin = 120; P.fadeAt = 0.3; P.fadeIn = 0.05;
        this._emit('dust', x + rnd(-12, 12), y + rnd(-12, 12), 6);
        P = this._reset();
        P.a = -90; P.spread = 120; P.sMin = 15; P.sMax = 70; P.lMin = 700; P.lMax = 1500;
        P.scMin = 0.35; P.scMax = 0.75; P.scEnd = 0.2; P.alpha = 0.95; P.tints = TINT.ember; P.ay = -70; P.drag = 1.5; P.fadeAt = 0.5;
        this._emit('glow', x + rnd(-12, 12), y + rnd(-12, 12), 7);
        P = this._reset();
        P.spread = 360; P.sMin = 30; P.sMax = 120; P.lMin = 500; P.lMax = 900; P.scMin = 0.5; P.scMax = 0.9;
        P.tints = TINT.ash; P.drag = 5; P.spin = 400; P.fadeAt = 0.5;
        this._emit('dirt', x, y, 4);
    }

    // ------------------------------------------------------------------ world

    splinters(x, y) {
        let P = this._reset();
        P.spread = 360; P.sMin = 90; P.sMax = 340; P.lMin = 500; P.lMax = 1000;
        P.scMin = 0.9; P.scMax = 1.8; P.scY = 1.1; P.tints = TINT.wood; P.drag = 5.5; P.spin = 900; P.fadeAt = 0.7;
        this._emit('splinter', x, y, 16);
        P.sMin = 40; P.sMax = 140; P.scMin = 1.6; P.scMax = 2.4; P.spin = 500;  // a few chunky planks
        this._emit('splinter', x, y, 5);
        P = this._reset();
        P.spread = 360; P.sMin = 20; P.sMax = 90; P.lMin = 500; P.lMax = 1000;
        P.scMin = 0.6; P.scMax = 1.0; P.scEnd = 2.5; P.alpha = 0.45; P.tints = TINT.dust; P.drag = 2.5; P.spin = 60; P.fadeAt = 0.25; P.fadeIn = 0.05;
        this._emit('dust', x, y, 7);
    }

    /** Sparkle ring when collecting a pickup. */
    pickup(x, y, color = 0xffe080) {
        const P = this._reset();
        this._oneTint[0] = color;
        P.ring = 14; P.ringI = 0; P.a = Math.random() * 360; P.sMin = 110; P.sMax = 130; P.lMin = 320; P.lMax = 420;
        P.scMin = 0.6; P.scMax = 0.8; P.scEnd = 0.1; P.tints = this._oneTint; P.drag = 5; P.fadeAt = 0.4;
        this._emit('glow', x, y, 14);
        P.ring = 0; P.spread = 360; P.sMin = 10; P.sMax = 50; P.lMin = 400; P.lMax = 700; P.ay = -60; P.scMin = 0.3; P.scMax = 0.6;
        P.tints = TINT.swing;
        this._emit('glow', x, y, 6);
    }

    footDust(x, y) {
        const P = this._reset();
        P.spread = 360; P.sMin = 5; P.sMax = 25; P.lMin = 300; P.lMax = 550;
        P.scMin = 0.18; P.scMax = 0.3; P.scEnd = 1.8; P.alpha = 0.3; P.tints = TINT.dustGrass; P.drag = 3; P.fadeAt = 0.2; P.fadeIn = 0.1;
        this._emit('dust', x, y, 1);
    }

    /** Occasional rising ember above a torch flame (call at random intervals, e.g. 2–4× per second). */
    torchEmbers(x, y) {
        const P = this._reset();
        P.a = -90; P.spread = 50; P.sMin = 15; P.sMax = 45; P.lMin = 700; P.lMax = 1500;
        P.scMin = 0.22; P.scMax = 0.45; P.scEnd = 0.15; P.tints = TINT.ember; P.ay = -25; P.ax = rnd(-12, 12); P.drag = 0.6; P.fadeAt = 0.45;
        this._emit('glow', x + rnd(-3, 3), y + rnd(-3, 3), 1);
    }

    get aliveCount() {
        let n = 0;
        for (const e of this._emitters) n += e.getAliveParticleCount();
        return n;
    }

    destroy() {
        if (this._destroyed) return;
        this._destroyed = true;
        for (const e of this._emitters) e.destroy();
        this._emitters.length = 0;
    }
}

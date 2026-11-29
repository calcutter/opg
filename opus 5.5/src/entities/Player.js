// Player: physics circle body, smooth accel/decel, aim rotation, held weapon sprite, hurt/i-frames/knockback, death.
import Phaser from 'phaser';
import { PLAYER, DEPTH, ySortDepth, EVT } from '../game/constants.js';
import { sfx } from './support.js';

const ACCEL = 16;   // 1/s exponential approach when input held
const DECEL = 11;   // 1/s when releasing
const HAND = { x: 13, y: 9 }; // weapon grip offset (player-local, facing +X)

export class Player {
    constructor(game, x, y) {
        this.game = game; // Game scene
        const scene = game;
        this.scene = scene;
        this.shadow = scene.add.image(x, y + 12, 'gp_shadow').setDepth(DEPTH.SHADOW).setScale(0.9);
        this.sprite = scene.physics.add.sprite(x, y, 'player');
        this.sprite.setDepth(ySortDepth(y));
        const fw = this.sprite.frame.width, fh = this.sprite.frame.height;
        this.sprite.body.setCircle(PLAYER.radius, fw / 2 - PLAYER.radius, fh / 2 - PLAYER.radius);
        this.sprite.body.setCollideWorldBounds(true);
        this.weaponSprite = scene.add.image(x, y, 'shovel').setOrigin(0.12, 0.5);
        this.hp = PLAYER.maxHp;
        this.maxHp = PLAYER.maxHp;
        this.vx = 0; this.vy = 0;
        this.kx = 0; this.ky = 0; // knockback velocity (decays)
        this.aim = 0;
        this.dead = false;
        this.invulnUntil = 0;
        this.flashUntil = 0;
        this.walkT = 0;
        this.stepT = 0;
        this.weaponKey = 'shovel';
        this.swing = null;         // {start, dur, from, to}
        this.swingDir = 1;
        this.recoil = 0;            // px, decays
        this.god = false;
        this.speedMul = 1;
    }

    get x() { return this.sprite.x; }
    get y() { return this.sprite.y; }

    setWeapon(key) {
        this.weaponKey = key;
        const tex = key === 'shovel' ? 'shovel' : 'gun_' + key;
        this.weaponSprite.setTexture(tex);
        this.weaponSprite.setOrigin(key === 'shovel' ? 0.12 : 0.18, 0.5);
        this.swing = null;
    }

    startSwing(time, dur, arcDeg) {
        const half = Phaser.Math.DegToRad(arcDeg / 2);
        this.swingDir *= -1;
        this.swing = { start: time, dur, from: -half * this.swingDir, to: half * this.swingDir };
    }

    kick(px) { this.recoil = Math.min(14, this.recoil + px); }

    /** Tip of the held weapon in world space (for muzzle flash / bullet spawn). */
    muzzle(out, forward = 40) {
        const c = Math.cos(this.aim), s = Math.sin(this.aim);
        out.x = this.x + c * (HAND.x + forward) - s * HAND.y * 0.5;
        out.y = this.y + s * (HAND.x + forward) + c * HAND.y * 0.5;
        return out;
    }

    update(time, delta, input) {
        const dt = delta / 1000;
        const spr = this.sprite;
        if (this.dead) { this.sprite.body.setVelocity(0, 0); this._syncAttachments(time); return; }

        // Slow regeneration after a few seconds without taking damage (1 HP/s, HUD updated per whole point)
        if (this.hp < this.maxHp && time - (this.lastHurtAt || 0) > PLAYER.regenDelayMs) {
            this.regenAcc = (this.regenAcc || 0) + PLAYER.regenPerSec * dt;
            if (this.regenAcc >= 1) { const n = Math.floor(this.regenAcc); this.regenAcc -= n; this.heal(n); }
        }

        // Movement (frame-rate independent exponential smoothing)
        const tx = input.moveX * PLAYER.speed * this.speedMul, ty = input.moveY * PLAYER.speed * this.speedMul;
        const moving = (input.moveX !== 0 || input.moveY !== 0);
        const k = 1 - Math.exp(-(moving ? ACCEL : DECEL) * dt);
        this.vx += (tx - this.vx) * k;
        this.vy += (ty - this.vy) * k;
        const kd = Math.exp(-9 * dt);
        this.kx *= kd; this.ky *= kd;
        spr.body.setVelocity(this.vx + this.kx, this.vy + this.ky);
        // If we hit a wall, bleed velocity so we don't "stick" with stored speed
        const b = spr.body.blocked;
        if (b.left && this.vx < 0) this.vx *= 0.5;
        if (b.right && this.vx > 0) this.vx *= 0.5;
        if (b.up && this.vy < 0) this.vy *= 0.5;
        if (b.down && this.vy > 0) this.vy *= 0.5;

        // Aim / facing
        this.aim = input.aimAngle;
        spr.rotation = this.aim;

        // Walk bob + footsteps
        const sp = Math.hypot(this.vx, this.vy);
        if (sp > 30) {
            this.walkT += dt * (6 + sp / 40);
            this.stepT -= delta * (sp / PLAYER.speed);
            if (this.stepT <= 0) {
                this.stepT = 300;
                sfx('sfx_footstep', { volume: 0.25, detune: 200, throttleMs: 120 });
                this.game.particles.footDust(this.x - Math.cos(this.aim) * 6, this.y + 10);
            }
        } else {
            this.walkT += (Math.round(this.walkT / Math.PI) * Math.PI - this.walkT) * Math.min(1, dt * 10);
        }
        const bob = Math.sin(this.walkT);
        spr.setScale(1 + Math.abs(bob) * 0.04, 1 - Math.abs(bob) * 0.03);

        // Hurt flash / i-frame flicker
        if (time < this.flashUntil) { spr.setTint(0xffffff); spr.setTintMode(Phaser.TintModes.FILL); }
        else { spr.clearTint(); spr.setTintMode(Phaser.TintModes.MULTIPLY); }
        spr.setAlpha(time < this.invulnUntil && time >= this.flashUntil ? (Math.floor(time / 60) % 2 ? 0.45 : 1) : 1);

        this.recoil *= Math.exp(-18 * dt);
        this._syncAttachments(time, bob);
    }

    _syncAttachments(time, bob = 0) {
        const spr = this.sprite;
        spr.setDepth(ySortDepth(spr.y) + 8); // small bias: adjacent enemies draw under the player (readability)
        this.shadow.setPosition(spr.x, spr.y + 12);
        const w = this.weaponSprite;
        let rel = this.weaponKey === 'shovel' ? 0.6 : 0;
        let reach = 0;
        if (this.swing) {
            const p = (time - this.swing.start) / this.swing.dur;
            if (p >= 1.6) this.swing = null;
            else {
                const e = p >= 1 ? 1 : 1 - Math.pow(1 - p, 3); // ease out
                rel = this.swing.from + (this.swing.to - this.swing.from) * e;
                reach = p < 1 ? 8 * Math.sin(p * Math.PI) : 0;
                if (p >= 1) rel = Phaser.Math.Linear(this.swing.to, 0.6, (p - 1) / 0.6);
            }
        }
        const a = this.aim;
        const c = Math.cos(a), s = Math.sin(a);
        const hx = HAND.x - this.recoil + reach, hy = HAND.y + bob * 1.5;
        w.setPosition(spr.x + c * hx - s * hy, spr.y + s * hx + c * hy);
        w.setRotation(a + rel);
        // Draw weapon above the player when pointing "down" the screen, below when pointing up
        w.setDepth(spr.depth + (Math.sin(a + rel) > -0.2 ? 0.05 : -0.05));
        w.setVisible(!this.dead);
        w.setAlpha(spr.alpha);
    }

    /** @returns {boolean} true if damage applied */
    hurt(amount, fromX, fromY, time) {
        if (this.dead || this.god || time < this.invulnUntil) return false;
        this.hp = Math.max(0, this.hp - amount);
        this.lastHurtAt = time; this.regenAcc = 0;
        this.invulnUntil = time + PLAYER.iframesMs;
        this.flashUntil = time + 70;
        const dx = this.x - fromX, dy = this.y - fromY;
        const d = Math.hypot(dx, dy) || 1;
        this.kx += (dx / d) * 360; this.ky += (dy / d) * 360;
        this.scene.game.events.emit(EVT.HP_CHANGED, this.hp, this.maxHp);
        sfx('sfx_player_hurt', { volume: 0.8, detune: 120 });
        this.game.particles.blood(this.x, this.y, Math.atan2(dy, dx), 'player');
        this.scene.cameras.main.shake(140, 0.006);
        if (this.hp <= 0) this.die(time);
        return true;
    }

    heal(n) {
        const before = this.hp;
        this.hp = Math.min(this.maxHp, this.hp + n);
        this.scene.game.events.emit(EVT.HP_CHANGED, this.hp, this.maxHp);
        return this.hp - before;
    }

    die(time) {
        if (this.dead) return;
        this.dead = true;
        this.sprite.body.setVelocity(0, 0);
        this.sprite.body.enable = false;
        this.sprite.clearTint(); this.sprite.setTintMode(Phaser.TintModes.MULTIPLY);
        this.sprite.setTint(0xff8080);
        this.sprite.setAlpha(1);
        sfx('sfx_player_die', { volume: 1 });
        this.game.particles.blood(this.x, this.y, this.aim + Math.PI, 'player');
        this.game.particles.death(this.x, this.y, 'player');
        this.scene.tweens.add({ targets: this.sprite, rotation: this.sprite.rotation + 1.6, scaleX: 0.9, scaleY: 0.9, duration: 700, ease: 'Cubic.easeOut' });
        this.scene.tweens.add({ targets: this.sprite, alpha: 0.55, duration: 1600, delay: 400 });
    }

    destroy() {
        this.sprite.destroy(); this.weaponSprite.destroy(); this.shadow.destroy();
    }
}

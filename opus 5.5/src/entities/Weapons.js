// Weapons: shovel melee arc, handgun & shotgun with pooled projectiles, ammo + auto-switch rules.
import Phaser from 'phaser';
import { WEAPONS, WEAPON_ORDER, DEPTH, EVT } from '../game/constants.js';
import { sfx } from './support.js';

const BULLET_POOL = 90;
const STEP_PX = 12; // projectile sub-step length for hit tests (prevents tunnelling)

export class Weapons {
    constructor(game) {
        this.game = game;
        this.scene = game;
        this.current = 'shovel';
        this.owned = { shovel: true, handgun: false, shotgun: false };
        this.ammo = { handgun: 0, shotgun: 0 };
        this.nextFire = 0;
        this.pendingMelee = null;
        this.bullets = [];
        this.freeBullets = [];
        for (let i = 0; i < BULLET_POOL; i++) {
            const b = game.add.image(0, 0, 'bullet').setVisible(false).setActive(false).setDepth(DEPTH.WORLD_UI - 3).setBlendMode(Phaser.BlendModes.ADD);
            this.freeBullets.push(b);
        }
        this.swoosh = game.add.image(0, 0, 'swoosh').setVisible(false).setDepth(DEPTH.WORLD_UI - 2).setBlendMode(Phaser.BlendModes.ADD);
        this.flashSprite = game.add.image(0, 0, 'gp_glow').setVisible(false).setDepth(DEPTH.WORLD_UI - 2).setBlendMode(Phaser.BlendModes.ADD).setTint(0xffd27a);
        this._m = { x: 0, y: 0 };
        this._hitList = [];
        this._emptyT = 0;
    }

    // ---------------------------------------------------------------- state / events
    emitState() {
        const ev = this.scene.game.events;
        const ammo = this.current === 'shovel' ? Infinity : this.ammo[this.current];
        ev.emit(EVT.WEAPON_CHANGED, { weapon: this.current, ammo, owned: { handgun: this.owned.handgun, shotgun: this.owned.shotgun } });
        this.emitAmmo();
    }
    emitAmmo() {
        const ammo = this.current === 'shovel' ? Infinity : this.ammo[this.current];
        this.scene.game.events.emit(EVT.AMMO_CHANGED, { weapon: this.current, ammo, ammoByWeapon: { ...this.ammo } });
    }

    /** @param {number|'next'|'prev'|string} which index (0..2), cycle direction, or weapon key */
    select(which) {
        if (this.game.player.dead || this.game.ended) return;
        let key = null;
        if (which === 'next' || which === 'prev') {
            const dir = which === 'next' ? 1 : -1;
            let i = WEAPON_ORDER.indexOf(this.current);
            for (let n = 0; n < WEAPON_ORDER.length; n++) {
                i = (i + dir + WEAPON_ORDER.length) % WEAPON_ORDER.length;
                const k = WEAPON_ORDER[i];
                if (this.owned[k] && (k === 'shovel' || this.ammo[k] > 0)) { key = k; break; }
            }
        } else if (typeof which === 'number') key = WEAPON_ORDER[which];
        else key = which;
        if (!key || key === this.current) return;
        if (!this.owned[key]) { sfx('sfx_empty_click', { volume: 0.4, throttleMs: 150 }); return; }
        if (key !== 'shovel' && this.ammo[key] <= 0) { sfx('sfx_empty_click', { volume: 0.5, throttleMs: 150 }); return; }
        this._equip(key);
    }

    _equip(key) {
        this.current = key;
        this.game.player.setWeapon(key);
        this.pendingMelee = null;
        // tiny equip delay so switching can't be used to skip cooldowns entirely
        this.nextFire = Math.max(this.nextFire, this.scene.time.now + 90);
        sfx('sfx_reload', { volume: key === 'shovel' ? 0.25 : 0.45, rate: key === 'shovel' ? 1.4 : 1 });
        this.emitState();
    }

    _autoSwitch() {
        const other = this.current === 'handgun' ? 'shotgun' : 'handgun';
        if (this.owned[other] && this.ammo[other] > 0) this._equip(other);
        else this._equip('shovel');
    }

    /** Gun pickup. Returns toast text. */
    giveWeapon(key) {
        const def = WEAPONS[key];
        const first = !this.owned[key];
        this.owned[key] = true;
        this.ammo[key] = Math.min(def.maxAmmo, this.ammo[key] + def.pickupAmmo);
        if (first || this.current === 'shovel') this._equip(key);
        else this.emitState();
        return first ? def.name.toUpperCase() + '!' : `+${def.pickupAmmo} ${def.name} ammo`;
    }

    /** Ammo pickup. Returns toast text. */
    giveAmmo(key) {
        const def = WEAPONS[key];
        this.ammo[key] = Math.min(def.maxAmmo, this.ammo[key] + def.pickupAmmo);
        if (this.current === 'shovel' && this.owned[key]) this._equip(key);
        else this.emitAmmo();
        return `+${def.pickupAmmo} ${def.name} ammo`;
    }

    // ---------------------------------------------------------------- per-frame
    update(time, delta, input) {
        const p = this.game.player;
        if (this.pendingMelee && time >= this.pendingMelee.at) { this._meleeHit(this.pendingMelee.angle, time); this.pendingMelee = null; }
        if (input.firing && !p.dead && !this.game.ended && time >= this.nextFire) this._fire(time);
        this._updateBullets(time, delta);
        // swoosh follows the player while visible
        if (this.swoosh.visible) this.swoosh.setPosition(p.x, p.y);
        if (this.flashSprite.visible && time > this.flashUntil) this.flashSprite.setVisible(false);
    }

    _fire(time) {
        const key = this.current;
        const def = WEAPONS[key];
        const p = this.game.player;
        const aim = p.aim;
        if (key === 'shovel') {
            this.nextFire = time + def.cooldownMs;
            p.startSwing(time, def.swingMs, def.arcDeg);
            p.kx += Math.cos(aim) * 70; p.ky += Math.sin(aim) * 70; // small lunge into the swing
            this.pendingMelee = { at: time + def.swingMs * 0.3, angle: aim };
            sfx('sfx_shovel_swing', { volume: 0.55, detune: 180 });
            const k = (def.range + 14) / 52;
            const sw = this.swoosh;
            sw.setPosition(p.x, p.y).setRotation(aim).setVisible(true).setAlpha(0.75).setScale(k * 0.8, k * 0.8 * (p.swingDir > 0 ? 1 : -1));
            this.scene.tweens.killTweensOf(sw);
            this.scene.tweens.add({ targets: sw, alpha: 0, scaleX: k * 1.05, scaleY: k * 1.05 * (p.swingDir > 0 ? 1 : -1), duration: 200, ease: 'Quad.easeOut', onComplete: () => sw.setVisible(false) });
            this.game.particles.swingTrail(p.x, p.y, aim, def.range, p.swingDir);
            return;
        }
        if (this.ammo[key] <= 0) {
            sfx('sfx_empty_click', { volume: 0.5, throttleMs: 200 });
            this.nextFire = time + 250;
            this._autoSwitch();
            return;
        }
        this.ammo[key]--;
        this.nextFire = time + def.cooldownMs;
        const m = p.muzzle(this._m, key === 'shotgun' ? 46 : 30);
        const big = key === 'shotgun';
        if (big) {
            for (let i = 0; i < def.pellets; i++) {
                const a = aim + Phaser.Math.DegToRad(((i + 0.5) / def.pellets - 0.5) * def.spreadDeg + (Math.random() - 0.5) * 6);
                this._spawnBullet('pellet', m.x, m.y, a, def.bulletSpeed * (0.85 + Math.random() * 0.25), def.range * (0.85 + Math.random() * 0.2), def.damage, def.knockback);
            }
            sfx('sfx_shotgun', { volume: 0.9, detune: 80 });
            this.scene.cameras.main.shake(120, 0.004);
            p.kick(11);
            p.kx -= Math.cos(aim) * 90; p.ky -= Math.sin(aim) * 90;
            this.game.cameraKick(aim, 10);
        } else {
            const a = aim + Phaser.Math.DegToRad((Math.random() - 0.5) * 2 * def.spreadDeg);
            this._spawnBullet('bullet', m.x, m.y, a, def.bulletSpeed, def.range, def.damage, def.knockback);
            sfx('sfx_handgun', { volume: 0.6, detune: 120 });
            this.scene.cameras.main.shake(45, 0.0012);
            p.kick(4);
            this.game.cameraKick(aim, 3);
        }
        this.game.lighting.flash(m.x, m.y, big ? 380 : 250, 0xffc870, big ? 90 : 60);
        this.game.particles.muzzle(m.x, m.y, aim, big);
        this.game.particles.shellCasing(p.x, p.y, aim, big);
        const fs = this.flashSprite;
        fs.setPosition(m.x, m.y).setVisible(true).setScale(big ? 1.4 : 0.8).setAlpha(0.9).setRotation(Math.random() * 6);
        this.flashUntil = time + (big ? 50 : 35);
        this.emitAmmo();
        if (this.ammo[key] <= 0) this._autoSwitch();
    }

    _meleeHit(angle, time) {
        const def = WEAPONS.shovel;
        const p = this.game.player;
        const half = Phaser.Math.DegToRad(def.arcDeg / 2);
        const list = this.game.enemies.queryCircle(p.x, p.y, def.range, this._hitList);
        let hits = 0;
        for (let i = 0; i < list.length; i++) {
            const e = list[i];
            const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy) || 1;
            const slack = Math.asin(Math.min(1, e.def.radius / d));
            const diff = Math.abs(Phaser.Math.Angle.Wrap(Math.atan2(dy, dx) - angle));
            if (diff > half + slack && d > e.def.radius + 8) continue;
            if (this.game.enemies.damage(e, def.damage, Math.atan2(dy, dx), def.knockback, time)) hits++;
        }
        const crateHits = this.game.crates ? this.game.crates.hitArc(p.x, p.y, def.range + 10, angle, half, def.damage, time) : 0;
        if (hits || crateHits) {
            sfx('sfx_shovel_hit', { volume: 0.8, detune: 150 });
            this.game.hitstop(hits >= 3 ? 50 : 36);
            this.scene.cameras.main.shake(80, hits >= 3 ? 0.004 : 0.0025);
            this.game.cameraKick(angle + Math.PI, -4);
        }
    }

    // ---------------------------------------------------------------- projectiles
    _spawnBullet(kind, x, y, angle, speed, range, dmg, knock) {
        let b = this.freeBullets.pop();
        if (!b) b = this.bullets.shift(); // recycle oldest
        if (!b) return;
        b.setTexture(kind).setPosition(x, y).setRotation(angle).setVisible(true).setActive(true).setAlpha(1).setScale(kind === 'pellet' ? 1 : 1.1, 1);
        b.kind = kind; b.vx = Math.cos(angle) * speed; b.vy = Math.sin(angle) * speed; b.ang = angle;
        b.speed = speed; b.range = range; b.travel = 0; b.dmg = dmg; b.knock = knock;
        this.bullets.push(b);
        // first-frame check: muzzle inside a wall / enemy point-blank
        this._stepBullet(b, 0, this.scene.time.now);
    }

    _killBullet(b, i) {
        b.setVisible(false).setActive(false);
        const last = this.bullets.length - 1;
        if (i !== last) this.bullets[i] = this.bullets[last];
        this.bullets.pop();
        this.freeBullets.push(b);
    }

    _updateBullets(time, delta) {
        const dt = Math.min(0.05, delta / 1000);
        for (let i = this.bullets.length - 1; i >= 0; i--) {
            const b = this.bullets[i];
            const dist = b.speed * dt;
            const steps = Math.max(1, Math.ceil(dist / STEP_PX));
            let dead = false;
            for (let s = 0; s < steps && !dead; s++) dead = this._stepBullet(b, dist / steps, time);
            if (!dead && b.travel >= b.range) dead = true;
            if (dead) { this._killBullet(b, i); continue; }
            if (b.kind === 'pellet') { const f = b.travel / b.range; b.setAlpha(f > 0.6 ? 1 - (f - 0.6) / 0.4 : 1); }
        }
    }

    /** Advance by `step` px and test hits. Returns true if the projectile is consumed. */
    _stepBullet(b, step, time) {
        b.x += (b.vx / b.speed) * step; b.y += (b.vy / b.speed) * step;
        b.travel += step;
        const g = this.game;
        // Enemies
        const hit = g.enemies.queryCircle(b.x, b.y, b.kind === 'pellet' ? 5 : 4, this._hitList);
        if (hit.length) {
            const e = hit[0];
            const f = b.kind === 'pellet' ? 1 - 0.5 * Math.min(1, b.travel / b.range) : 1;
            g.enemies.damage(e, b.dmg * f, b.ang, b.knock * f, time);
            g.particles.bulletImpact(b.x, b.y, b.ang + Math.PI);
            return true;
        }
        // Static obstacles & crates
        const bodies = this.scene.physics.overlapCirc(b.x, b.y, 3, false, true);
        for (let i = 0; i < bodies.length; i++) {
            const go = bodies[i].gameObject;
            if (go && (go.isPassable || go.blocksShots === false)) continue;
            if (go && go.crate) { g.crates.damage(go.crate, b.dmg * 0.7, b.ang, time); g.particles.splinters(b.x, b.y); return true; }
            g.particles.bulletImpact(b.x, b.y, b.ang + Math.PI);
            return true;
        }
        return false;
    }

    destroy() {}
}

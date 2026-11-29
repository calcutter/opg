// Crates (static bodies, breakable) and pickups (bob, glow, magnet, auto-collect).
import Phaser from 'phaser';
import { CRATE, DEPTH, ySortDepth, EVT, PICKUP_HEALTH, COLORS, PLAYER } from '../game/constants.js';
import { sfx } from './support.js';

const PICKUP_R = 26;
const ENEMY_DROP_CHANCE = 0.035;
const ENEMY_DROP_LIFE = 16000;
const MAGNET_R = 120;
const GLOW = {
    pickup_handgun: 0xffd080, pickup_shotgun: 0xffa060, pickup_ammo_handgun: 0xfff0a0,
    pickup_ammo_shotgun: 0xffc080, pickup_health: 0xff6060, pickup_flashlight: 0xd0f0ff
};

export class Crates {
    constructor(game, list) {
        this.game = game;
        this.scene = game;
        this.group = game.physics.add.staticGroup();
        this.crates = [];
        this.pickups = [];
        this.glints = [];
        for (const c of list || []) this._makeCrate(c.x, c.y, !!c.flashlight);
    }

    _makeCrate(x, y, flashlight) {
        const img = this.group.create(x, y, 'crate');
        img.setDepth(ySortDepth(y + 18));
        img.body.setSize(38, 38);
        img.setAngle((Math.random() - 0.5) * 8);
        const c = { img, x, y, hp: CRATE.hp, flashlight, broken: false, glint: null, light: null };
        img.crate = c;
        if (flashlight) {
            c.glint = this.scene.add.image(x + 12, y - 12, 'gp_glint').setDepth(DEPTH.WORLD_UI - 4).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0).setScale(0.6);
            c.glintPhase = Math.random() * 3000;
            c.light = this.game.lighting.addLight({ x, y, radius: 70, color: 0xb8d8ff, intensity: 0.45, flicker: 0.1 });
        }
        this.crates.push(c);
    }

    /** Melee arc test; returns number of crates hit. */
    hitArc(px, py, range, angle, half, dmg, time) {
        let n = 0;
        for (const c of this.crates) {
            if (c.broken) continue;
            const dx = c.x - px, dy = c.y - py;
            const d = Math.hypot(dx, dy);
            if (d > range + 20) continue;
            const diff = Math.abs(Phaser.Math.Angle.Wrap(Math.atan2(dy, dx) - angle));
            if (diff > half + 0.35 && d > 34) continue;
            this.damage(c, dmg, Math.atan2(dy, dx), time);
            n++;
        }
        return n;
    }

    damage(c, dmg, angle, time) {
        if (c.broken) return;
        c.hp -= dmg;
        if (c.hp <= 0) { this._break(c, angle); return; }
        // wobble
        const img = c.img;
        this.scene.tweens.killTweensOf(img);
        img.setScale(1);
        this.scene.tweens.add({ targets: img, scaleX: 1.12, scaleY: 0.9, angle: img.angle + (Math.random() < 0.5 ? -7 : 7), duration: 60, yoyo: true, ease: 'Quad.easeOut' });
        this.game.particles.splinters(c.x, c.y);
        sfx('sfx_shovel_hit', { volume: 0.35, rate: 1.4, throttleMs: 60 });
    }

    _break(c, angle) {
        c.broken = true;
        this.scene.tweens.killTweensOf(c.img);
        this.group.remove(c.img, true, true);
        if (c.glint) c.glint.destroy();
        if (c.light != null) this.game.lighting.removeLight(c.light);
        this.game.particles.splinters(c.x, c.y);
        this.game.particles.splinters(c.x, c.y);
        sfx('sfx_crate_break', { volume: 0.8, detune: 150 });
        this.scene.cameras.main.shake(70, 0.002);
        const drop = this._rollDrop(c);
        if (drop) this.spawnPickup(drop, c.x, c.y);
    }

    _rollDrop(c) {
        if (c.flashlight) return 'flashlight';
        const w = this.game.weapons;
        const r = Math.random();
        if (r < 0.30) return w.owned.handgun ? 'ammo_handgun' : 'handgun';
        if (r < 0.52) return w.owned.shotgun ? 'ammo_shotgun' : 'shotgun';
        if (r < 0.77) return 'health';
        return null;
    }

    /** Small chance an enemy drops something (keeps guns relevant late-game). Brutes always drop. */
    enemyDrop(x, y, kind) {
        const w = this.game.weapons;
        const r = Math.random();
        const chance = kind === 'brute' ? 1 : ENEMY_DROP_CHANCE;
        if (r >= chance) return;
        const opts = [];
        if (w.owned.handgun) opts.push('ammo_handgun', 'ammo_handgun');
        if (w.owned.shotgun) opts.push('ammo_shotgun');
        if (this.game.player.hp < this.game.player.maxHp * 0.6 || kind === 'brute') opts.push('health');
        if (!opts.length) return;
        const pk = this.spawnPickup(opts[(Math.random() * opts.length) | 0], x, y);
        pk.expires = this.scene.time.now + ENEMY_DROP_LIFE;
    }

    spawnPickup(type, x, y) {
        const key = 'pickup_' + type;
        const glow = this.scene.add.image(x, y, 'gp_glow').setDepth(DEPTH.WORLD_UI - 5).setBlendMode(Phaser.BlendModes.ADD).setTint(GLOW[key] || 0xffffff).setAlpha(0.35).setScale(0.9);
        const img = this.scene.add.image(x, y, key).setDepth(DEPTH.WORLD_UI - 4).setScale(0.2);
        const pk = { type, img, glow, x, y, born: this.scene.time.now, vx: 0, vy: 0, phase: Math.random() * 6, done: false };
        // pop out of the crate
        const a = Math.random() * Math.PI * 2;
        pk.tx = x + Math.cos(a) * 18; pk.ty = y + Math.sin(a) * 18;
        this.scene.tweens.add({ targets: img, scale: 1, duration: 260, ease: 'Back.easeOut' });
        this.pickups.push(pk);
        return pk;
    }

    update(time, delta) {
        const dt = Math.min(0.05, delta / 1000);
        const p = this.game.player;
        for (const c of this.crates) {
            if (!c.glint || c.broken) continue;
            const ph = ((time + c.glintPhase) % 2600) / 2600;
            const a = ph < 0.18 ? Math.sin((ph / 0.18) * Math.PI) : 0;
            c.glint.setAlpha(a * 0.8).setRotation(ph * 3).setScale(0.35 + a * 0.4);
        }
        for (let i = this.pickups.length - 1; i >= 0; i--) {
            const pk = this.pickups[i];
            const age = time - pk.born;
            if (pk.expires) {
                const left = pk.expires - time;
                if (left <= 0) { this.pickups.splice(i, 1); pk.img.destroy(); pk.glow.destroy(); continue; }
                pk.img.setVisible(left > 3000 || Math.floor(time / 120) % 2 === 0);
            }
            if (age < 260) { pk.x += (pk.tx - pk.x) * Math.min(1, dt * 12); pk.y += (pk.ty - pk.y) * Math.min(1, dt * 12); }
            const dx = p.x - pk.x, dy = p.y - pk.y, d = Math.hypot(dx, dy) || 1;
            const canTake = !(pk.type === 'health' && p.hp >= p.maxHp);
            if (!p.dead && age > 300 && canTake && d < MAGNET_R) {
                const pull = 900 * (1 - d / MAGNET_R) + 120;
                pk.vx += (dx / d) * pull * dt * 6; pk.vy += (dy / d) * pull * dt * 6;
                const sp = Math.hypot(pk.vx, pk.vy), max = 520;
                if (sp > max) { pk.vx *= max / sp; pk.vy *= max / sp; }
            } else { pk.vx *= 0.85; pk.vy *= 0.85; }
            pk.x += pk.vx * dt; pk.y += pk.vy * dt;
            const bob = Math.sin(time * 0.005 + pk.phase) * 4;
            pk.img.setPosition(pk.x, pk.y - 6 + bob);
            pk.glow.setPosition(pk.x, pk.y - 6 + bob).setAlpha(0.28 + 0.12 * Math.sin(time * 0.007 + pk.phase)).setScale(0.85 + 0.1 * Math.sin(time * 0.004 + pk.phase));
            if (!p.dead && age > 300 && canTake && d < PICKUP_R + PLAYER.radius) this._collect(pk, i);
        }
    }

    _collect(pk, i) {
        this.pickups.splice(i, 1);
        const g = this.game, w = g.weapons, ev = this.scene.game.events;
        let text = '', color = COLORS.uiText, key = 'sfx_pickup', col = GLOW['pickup_' + pk.type] || 0xffffff;
        switch (pk.type) {
            case 'handgun': text = w.giveWeapon('handgun'); color = COLORS.uiAccent; key = 'sfx_reload'; break;
            case 'shotgun': text = w.giveWeapon('shotgun'); color = COLORS.uiAccent; key = 'sfx_reload'; break;
            case 'ammo_handgun': text = w.giveAmmo('handgun'); break;
            case 'ammo_shotgun': text = w.giveAmmo('shotgun'); break;
            case 'health': { const h = g.player.heal(PICKUP_HEALTH); text = `+${Math.round(h)} HP`; color = COLORS.uiGood; key = 'sfx_health'; break; }
            case 'flashlight': g.enableFlashlight(); text = 'FLASHLIGHT!'; color = '#d0f0ff'; key = 'sfx_flashlight'; break;
        }
        ev.emit(EVT.TOAST, text, color);
        sfx(key, { volume: 0.8 });
        if (pk.type !== 'handgun' && pk.type !== 'shotgun' && key !== 'sfx_pickup') sfx('sfx_pickup', { volume: 0.5 });
        g.particles.pickup(pk.x, pk.y, col);
        this.scene.tweens.add({ targets: [pk.img, pk.glow], scale: 1.6, alpha: 0, duration: 200, onComplete: () => { pk.img.destroy(); pk.glow.destroy(); } });
    }

    destroy() {}
}

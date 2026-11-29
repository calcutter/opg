// Enemies: pooled zombie / skeleton / brute with RISING → CHASE (→ HURT) → DEAD states,
// flow-field pathing around buildings/water, spatial-grid separation, contact damage, and the spawner.
import Phaser from 'phaser';
import { ENEMIES, DEPTH, ySortDepth, EVT, TILE_SIZE, MAP_COLS, MAP_ROWS, WORLD_W, WORLD_H, PLAYER, RUN_SECONDS } from '../game/constants.js';
import { sfx, frameCount } from './support.js';

const RISING = 1, CHASE = 2, DEAD = 3, CRUMBLE = 4;
const POOL_MAX = 230;
const CELL = 64;
const GCOLS = Math.ceil(WORLD_W / CELL), GROWS = Math.ceil(WORLD_H / CELL);
const CONTACT_CD = 600;
const MASS = { zombie: 1, skeleton: 0.8, brute: 3.2 };
const EYE_TINT = { zombie: 0xffffff, skeleton: 0x99d8ff, brute: 0xffffff };
const ANIM_STEP = { zombie: 26, skeleton: 20, brute: 30 };
const SURGE_EVERY = 60;
const STOP_SPAWN_LAST = 20;

// ---------------------------------------------------------------------------------------------
// Flow field (BFS from the player's tile over walkable tiles; 8-neighbour without corner cutting)
class FlowField {
    constructor(walk) {
        this.walk = walk; // Uint8Array 1 = walkable
        const n = MAP_COLS * MAP_ROWS;
        this.dist = new Uint16Array(n);
        this.next = new Int32Array(n);
        this.queue = new Int32Array(n);
        this.srcTile = -1;
    }
    build(px, py) {
        const C = MAP_COLS, R = MAP_ROWS;
        let pc = Math.floor(px / TILE_SIZE), pr = Math.floor(py / TILE_SIZE);
        pc = Math.max(0, Math.min(C - 1, pc)); pr = Math.max(0, Math.min(R - 1, pr));
        const src = pr * C + pc;
        this.srcTile = src;
        const { dist, queue, walk, next } = this;
        dist.fill(65535);
        let qh = 0, qt = 0;
        dist[src] = 0; queue[qt++] = src;
        while (qh < qt) {
            const i = queue[qh++];
            const c = i % C, r = (i / C) | 0, d = dist[i] + 1;
            if (c > 0) { const j = i - 1; if (walk[j] && dist[j] === 65535) { dist[j] = d; queue[qt++] = j; } }
            if (c < C - 1) { const j = i + 1; if (walk[j] && dist[j] === 65535) { dist[j] = d; queue[qt++] = j; } }
            if (r > 0) { const j = i - C; if (walk[j] && dist[j] === 65535) { dist[j] = d; queue[qt++] = j; } }
            if (r < R - 1) { const j = i + C; if (walk[j] && dist[j] === 65535) { dist[j] = d; queue[qt++] = j; } }
        }
        // Best neighbour per tile (diagonals allowed when both orthogonals are walkable)
        for (let i = 0; i < qt; i++) {
            const t = queue[i];
            const c = t % C, r = (t / C) | 0;
            let best = t, bd = dist[t] * 2;
            const l = c > 0 && walk[t - 1], rr = c < C - 1 && walk[t + 1], u = r > 0 && walk[t - C], dn = r < R - 1 && walk[t + C];
            if (l && dist[t - 1] * 2 < bd) { bd = dist[t - 1] * 2; best = t - 1; }
            if (rr && dist[t + 1] * 2 < bd) { bd = dist[t + 1] * 2; best = t + 1; }
            if (u && dist[t - C] * 2 < bd) { bd = dist[t - C] * 2; best = t - C; }
            if (dn && dist[t + C] * 2 < bd) { bd = dist[t + C] * 2; best = t + C; }
            // diagonals: slightly preferred when strictly better (smoother paths)
            if (l && u && walk[t - C - 1] && dist[t - C - 1] * 2 + 1 < bd) { bd = dist[t - C - 1] * 2 + 1; best = t - C - 1; }
            if (rr && u && walk[t - C + 1] && dist[t - C + 1] * 2 + 1 < bd) { bd = dist[t - C + 1] * 2 + 1; best = t - C + 1; }
            if (l && dn && walk[t + C - 1] && dist[t + C - 1] * 2 + 1 < bd) { bd = dist[t + C - 1] * 2 + 1; best = t + C - 1; }
            if (rr && dn && walk[t + C + 1] && dist[t + C + 1] * 2 + 1 < bd) { bd = dist[t + C + 1] * 2 + 1; best = t + C + 1; }
            next[t] = best;
        }
    }
    /** Writes a unit direction into out; returns false if no path info. */
    dir(x, y, out) {
        const c = Math.floor(x / TILE_SIZE), r = Math.floor(y / TILE_SIZE);
        if (c < 0 || r < 0 || c >= MAP_COLS || r >= MAP_ROWS) return false;
        const t = r * MAP_COLS + c;
        if (this.dist[t] === 65535 || t === this.srcTile) return false;
        const n = this.next[t];
        const nx = (n % MAP_COLS + 0.5) * TILE_SIZE, ny = (((n / MAP_COLS) | 0) + 0.5) * TILE_SIZE;
        const dx = nx - x, dy = ny - y, d = Math.hypot(dx, dy) || 1;
        out.x = dx / d; out.y = dy / d;
        return true;
    }
}

// ---------------------------------------------------------------------------------------------
export class Enemies {
    constructor(game) {
        this.game = game;
        this.scene = game;
        this.group = game.physics.add.group();
        this.pool = [];
        this.free = [];
        this.active = [];
        this.mounds = [];
        this.corpses = [];
        this.corpseIdx = 0;
        this.head = new Int32Array(GCOLS * GROWS).fill(-1);
        this.nextInCell = new Int32Array(POOL_MAX);
        this.queryOut = [];
        this._v = { x: 0, y: 0 };
        this.kills = 0;
        this.speedT = 0;
        this.eyeAlpha = 1;
        this.frames = { zombie: frameCount(game, 'zombie'), skeleton: frameCount(game, 'skeleton'), brute: frameCount(game, 'brute') };

        // Walkability grid sampled from the world (works for real World and fallback)
        const walk = new Uint8Array(MAP_COLS * MAP_ROWS);
        const w = game.world;
        for (let r = 0; r < MAP_ROWS; r++) for (let c = 0; c < MAP_COLS; c++) {
            let ok = true;
            try { ok = w.isWalkable ? !!w.isWalkable((c + 0.5) * TILE_SIZE, (r + 0.5) * TILE_SIZE) : true; } catch (e) { ok = true; }
            walk[r * MAP_COLS + c] = ok ? 1 : 0;
        }
        this.flow = new FlowField(walk);
        this.flowT = 0;
        this.flowTile = -1;

        // Spawner state
        this.spawnT = 2.0;   // seconds until first spawn
        this.nextSurge = SURGE_EVERY;
        this.spawning = true;
        this.groanCooldown = 0;
    }

    get count() { return this.active.length; }

    // ---------------------------------------------------------------- pool
    _obtain(kind) {
        let e = this.free.pop();
        const def = ENEMIES[kind];
        if (!e) {
            if (this.pool.length >= POOL_MAX) return null;
            e = this.group.create(0, 0, kind);
            e.pid = this.pool.length;
            this.pool.push(e);
            e.eyes = this.scene.add.image(0, 0, 'gp_eyes').setDepth(DEPTH.WORLD_UI - 1).setBlendMode(Phaser.BlendModes.ADD);
            e.shadow = this.scene.add.image(0, 0, 'gp_shadow').setDepth(DEPTH.SHADOW);
        }
        e.setTexture(kind, this.frames[kind] ? 0 : undefined);
        e.kind = kind; e.def = def;
        e.setScale(def.scale);
        const fw = e.frame.width, fh = e.frame.height;
        const rs = def.radius / def.scale;
        e.body.setCircle(rs, fw / 2 - rs, fh / 2 - rs);
        e.setActive(true).setVisible(true).setAlpha(1);
        e.clearTint(); e.setTintMode(Phaser.TintModes.MULTIPLY);
        e.eyes.setVisible(true).setTint(EYE_TINT[kind]).setScale(kind === 'brute' ? 1.35 : 1);
        e.shadow.setVisible(true).setScale(def.radius / 14);
        e.idx = this.active.length;
        this.active.push(e);
        return e;
    }

    _release(e) {
        if (!e.active) return;
        e.setActive(false).setVisible(false);
        e.body.enable = false;
        e.body.setVelocity(0, 0);
        e.eyes.setVisible(false);
        e.shadow.setVisible(false);
        e.st = 0;
        const last = this.active.pop();
        if (last !== e) { this.active[e.idx] = last; last.idx = e.idx; }
        this.free.push(e);
    }

    _mound(x, y, scale) {
        let m = this.mounds.find((o) => !o.visible);
        if (!m) { m = this.scene.add.image(x, y, 'dirt_mound').setDepth(DEPTH.DECAL + 0.5); this.mounds.push(m); }
        m.setPosition(x, y + 6).setVisible(true).setAlpha(1).setScale(0.2 * scale).setRotation((Math.random() - 0.5) * 0.4);
        this.scene.tweens.add({ targets: m, scale: scale, duration: 220, ease: 'Back.easeOut' });
        return m;
    }

    _fadeMound(m, delay) {
        if (!m) return;
        this.scene.tweens.add({ targets: m, alpha: 0, delay, duration: 2200, onComplete: () => m.setVisible(false) });
    }

    _corpse(e) {
        const key = e.kind === 'skeleton' ? 'corpse_skeleton' : 'corpse_zombie';
        let c;
        if (this.corpses.length < 90) { c = this.scene.add.image(0, 0, key).setDepth(DEPTH.DECAL); this.corpses.push(c); }
        else { c = this.corpses[this.corpseIdx]; this.corpseIdx = (this.corpseIdx + 1) % this.corpses.length; this.scene.tweens.killTweensOf(c); }
        c.setTexture(key).setPosition(e.x, e.y).setRotation(e.rotation + (Math.random() - 0.5) * 0.6).setVisible(true).setAlpha(0.95);
        c.setScale(e.kind === 'brute' ? 1.45 : 1);
        if (e.kind === 'brute') c.setTint(0xb0c090); else c.clearTint();
        this.scene.tweens.add({ targets: c, alpha: 0, delay: 3500, duration: 2800, onComplete: () => c.setVisible(false) });
    }

    // ---------------------------------------------------------------- spawning
    spawn(kind, x, y, time) {
        const e = this._obtain(kind);
        if (!e) return null;
        const def = e.def;
        e.setPosition(x, y);
        e.bx = x; e.by = y; e._f = 0;
        e.body.enable = false;
        e.body.reset(x, y);
        e.st = RISING; e.t0 = time; e.riseMs = def.emergeMs;
        e.hp = def.hp; e.maxHp = def.hp;
        e.kx = 0; e.ky = 0; e.vx = 0; e.vy = 0;
        e.flashUntil = 0; e.hurtUntil = 0; e.contactReady = 0;
        e.speedMul = 0.88 + Math.random() * 0.24;
        e.phase = Math.random() * 10;
        e.animD = 0;
        e.dirX = 0; e.dirY = 0; e.pathT = Math.random() * 200;
        e.groanT = 2000 + Math.random() * 7000;
        e.detourUntil = 0; e.detourSign = 1; e.stuckMs = 0;
        e.dustT = 0;
        const p = this.game.player;
        e.rotation = Math.atan2(p.y - y, p.x - x);
        e.mound = this._mound(x, y, def.radius / 16);
        this.game.particles.dirt(x, y, kind === 'brute' ? 1.6 : 1);
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < 900) sfx('sfx_emerge', { volume: 0.55 * (1 - d / 900) + 0.05, detune: 150, throttleMs: 110 });
        this._applyRise(e, 0);
        return e;
    }

    _applyRise(e, p) {
        const ep = 1 - Math.pow(1 - p, 2);
        const s = e.def.scale * (0.45 + 0.55 * ep);
        e.setScale(s);
        e.setAlpha(0.15 + 0.85 * ep);
        const shake = (1 - p) * 2.2;
        e.x = e.bx + (Math.random() - 0.5) * shake;
        e.y = e.by + (Math.random() - 0.5) * shake + (1 - ep) * 8;
    }

    _pickKind(sec, t01) {
        const r = Math.random();
        if (sec >= ENEMIES.brute.fromSec && r < 0.045 + 0.05 * t01) return 'brute';
        if (sec >= ENEMIES.skeleton.fromSec && Math.random() < 0.22 + 0.25 * t01) return 'skeleton';
        return 'zombie';
    }

    _spawnPoint(minR, maxR, preferOffscreen) {
        const w = this.game.world, p = this.game.player;
        const view = this.scene.cameras.main.worldView;
        let last = null;
        for (let i = 0; i < 6; i++) {
            let pt = null;
            try { pt = w.findSpawnPoint(p.x, p.y, minR, maxR, 6); } catch (e) { pt = null; }
            if (!pt) continue;
            last = pt;
            if (!preferOffscreen) return pt;
            const m = 30;
            if (pt.x < view.x - m || pt.x > view.right + m || pt.y < view.y - m || pt.y > view.bottom + m) return pt;
        }
        return last;
    }

    _spawner(time, dtSec, sec, t01) {
        if (!this.spawning) return;
        if (sec >= RUN_SECONDS - STOP_SPAWN_LAST) { this.spawning = false; return; }
        // Surges
        if (sec >= this.nextSurge) {
            this.nextSurge += SURGE_EVERY;
            const n = 12 + Math.round(8 * t01) + Math.floor(Math.random() * 3);
            this.scene.game.events.emit(EVT.BANNER, 'THEY RISE');
            sfx('sfx_wave', { volume: 0.9 });
            this.game.lighting.pulseDanger(600);
            for (let i = 0; i < n; i++) {
                this.scene.time.delayedCall(i * 70, () => {
                    if (this.game.ended || !this.spawning) return;
                    const pt = this._spawnPoint(300, 640, false);
                    if (pt) this.spawn(this._pickKind(sec, t01), pt.x, pt.y, this.scene.time.now);
                });
            }
        }
        this.spawnT -= dtSec;
        if (this.spawnT > 0) return;
        this.spawnT = Phaser.Math.Linear(1.6, 0.22, Math.pow(t01, 0.8)) * (0.8 + Math.random() * 0.4);
        const cap = Math.round(Phaser.Math.Linear(40, 180, Math.min(1, t01 * 1.1)));
        const batch = 1 + Math.floor(3 * t01 + Math.random() * 0.8);
        for (let i = 0; i < batch && this.active.length < cap; i++) {
            const pt = this._spawnPoint(520, 900, true);
            if (pt) this.spawn(this._pickKind(sec, t01), pt.x, pt.y, time);
        }
    }

    // ---------------------------------------------------------------- queries
    _buildGrid() {
        this.head.fill(-1);
        const nx = this.nextInCell;
        for (let i = 0, n = this.active.length; i < n; i++) {
            const e = this.active[i];
            const c = Math.min(GCOLS - 1, Math.max(0, (e.x / CELL) | 0)), r = Math.min(GROWS - 1, Math.max(0, (e.y / CELL) | 0));
            const cell = r * GCOLS + c;
            nx[e.pid] = this.head[cell];
            this.head[cell] = e.pid;
        }
    }

    /** Fill `out` with active (alive) enemies whose circle intersects (x,y,r). Returns out. */
    queryCircle(x, y, r, out = this.queryOut, includeRising = false) {
        out.length = 0;
        const c0 = Math.max(0, ((x - r - 40) / CELL) | 0), c1 = Math.min(GCOLS - 1, ((x + r + 40) / CELL) | 0);
        const r0 = Math.max(0, ((y - r - 40) / CELL) | 0), r1 = Math.min(GROWS - 1, ((y + r + 40) / CELL) | 0);
        for (let gr = r0; gr <= r1; gr++) for (let gc = c0; gc <= c1; gc++) {
            for (let id = this.head[gr * GCOLS + gc]; id !== -1; id = this.nextInCell[id]) {
                const e = this.pool[id];
                if (!e.active || (e.st !== CHASE && !(includeRising && e.st === RISING))) continue;
                const rr = r + e.def.radius;
                const dx = e.x - x, dy = e.y - y;
                if (dx * dx + dy * dy <= rr * rr) out.push(e);
            }
        }
        return out;
    }

    nearest(x, y, maxR) {
        const list = this.queryCircle(x, y, maxR, []);
        let best = null, bd = Infinity;
        for (const e of list) { const d = (e.x - x) ** 2 + (e.y - y) ** 2; if (d < bd) { bd = d; best = e; } }
        return best;
    }

    // ---------------------------------------------------------------- damage
    /** @returns {boolean} whether damage was applied */
    damage(e, amount, angle, knock, time) {
        if (!e.active || e.st !== CHASE) return false;
        e.hp -= amount;
        const m = MASS[e.kind] || 1;
        const kv = Math.min(640, knock / m);
        e.kx += Math.cos(angle) * kv; e.ky += Math.sin(angle) * kv;
        const kl = Math.hypot(e.kx, e.ky);
        if (kl > 700) { e.kx *= 700 / kl; e.ky *= 700 / kl; }
        e.flashUntil = time + 75;
        e.hurtUntil = time + 140;
        this.game.particles.blood(e.x, e.y, angle, e.kind);
        sfx('sfx_enemy_hit', { volume: 0.5, detune: 250, throttleMs: 45 });
        if (e.hp <= 0) this.kill(e, angle, time);
        return true;
    }

    kill(e, angle, time) {
        if (e.st === DEAD) return;
        e.st = DEAD;
        this.kills++;
        this.scene.game.events.emit(EVT.KILLS_CHANGED, this.kills);
        this.game.particles.death(e.x, e.y, e.kind);
        sfx(e.kind === 'skeleton' ? 'sfx_skeleton_rattle' : 'sfx_enemy_die', { volume: e.kind === 'brute' ? 1 : 0.6, detune: 200, rate: e.kind === 'brute' ? 0.7 : 1, throttleMs: 50 });
        this._corpse(e);
        if (this.game.crates) this.game.crates.enemyDrop(e.x, e.y, e.kind);
        if (e.kind === 'brute') {
            this.scene.cameras.main.shake(180, 0.006);
            this.game.hitstop(70);
        }
        this._fadeMound(e.mound, 0); e.mound = null;
        this._release(e);
    }

    /** Victory: every enemy crumbles to dust in the sunlight. */
    crumbleAll() {
        this.spawning = false;
        const list = this.active.slice();
        list.forEach((e, i) => {
            e.st = CRUMBLE;
            e.body.setVelocity(0, 0);
            e.body.enable = false;
            const delay = 100 + Math.random() * 1400;
            this.scene.time.delayedCall(delay, () => {
                if (!e.active) return;
                this.game.particles.crumble(e.x, e.y);
                this.scene.tweens.add({ targets: e, alpha: 0, scale: e.scale * 0.6, duration: 450, onComplete: () => this._release(e) });
                if (e.mound) { this._fadeMound(e.mound, 0); e.mound = null; }
            });
        });
    }

    // ---------------------------------------------------------------- per-frame
    update(time, delta, sec, t01) {
        const dt = Math.min(0.05, delta / 1000);
        const g = this.game, p = g.player;
        this.eyeAlpha = 1 - Phaser.Math.SmoothStep(t01, 0.72, 0.97);
        if (!g.ended) this._spawner(time, dt, sec, t01);

        // Flow field from the player's tile (rebuilt when tile changes, throttled)
        this.flowT -= delta;
        const ptile = Math.floor(p.y / TILE_SIZE) * MAP_COLS + Math.floor(p.x / TILE_SIZE);
        if (this.flowT <= 0 && ptile !== this.flowTile) { this.flow.build(p.x, p.y); this.flowTile = ptile; this.flowT = 220; }

        this._buildGrid();
        const contactR = PLAYER.radius + 3;
        const kd = Math.exp(-7 * dt);
        const v = this._v;
        const arr = this.active;
        for (let i = arr.length - 1; i >= 0; i--) {
            const e = arr[i];
            if (!e || !e.active) continue;
            const def = e.def;
            if (e.st === RISING) {
                const pr = (time - e.t0) / e.riseMs;
                e.dustT -= delta;
                if (e.dustT <= 0) { e.dustT = 260; g.particles.dirt(e.x, e.y, 0.5); }
                if (pr >= 1) {
                    e.st = CHASE;
                    e.setScale(def.scale); e.setAlpha(1);
                    e.x = e.bx; e.y = e.by;
                    e.body.enable = true;
                    e.body.reset(e.x, e.y);
                    this._fadeMound(e.mound, 900); e.mound = null;
                } else {
                    this._applyRise(e, pr);
                    e.rotation = Math.atan2(p.y - e.y, p.x - e.x);
                }
                this._attach(e, time);
                continue;
            }
            if (e.st !== CHASE) { this._attach(e, time); continue; }

            const dx = p.x - e.x, dy = p.y - e.y;
            const dist = Math.hypot(dx, dy) || 1;
            // Path direction (re-evaluated every ~120 ms per enemy, staggered)
            e.pathT -= delta;
            if (e.pathT <= 0) {
                e.pathT = 100 + Math.random() * 60;
                if (dist < 110 || !this.flow.dir(e.x, e.y, v)) { v.x = dx / dist; v.y = dy / dist; }
                // blend toward direct line when close for smoother final approach
                else if (dist < 220) { const f = (220 - dist) / 110; v.x = v.x * (1 - f) + (dx / dist) * f; v.y = v.y * (1 - f) + (dy / dist) * f; }
                e.dirX = v.x; e.dirY = v.y;
            }
            let ux = e.dirX, uy = e.dirY;
            // Stuck → temporary detour
            if (time < e.detourUntil) {
                const a = e.detourSign * 1.2, c = Math.cos(a), s = Math.sin(a);
                const rx = ux * c - uy * s, ry = ux * s + uy * c; ux = rx; uy = ry;
            }
            const b = e.body;
            if ((b.blocked.left || b.blocked.right || b.blocked.up || b.blocked.down) && Math.hypot(b.velocity.x, b.velocity.y) < 20) {
                e.stuckMs += delta;
                if (e.stuckMs > 250) { e.stuckMs = 0; e.detourUntil = time + 450 + Math.random() * 300; e.detourSign = Math.random() < 0.5 ? -1 : 1; }
            } else e.stuckMs = Math.max(0, e.stuckMs - delta);

            // Speed
            let speed = (def.speed + (def.speedLate - def.speed) * t01) * e.speedMul;
            if (time < e.hurtUntil) speed *= 0.25;
            const touching = dist < def.radius + contactR + 2;
            if (touching) speed *= 0.15;
            const tvx = ux * speed, tvy = uy * speed;
            const kk = 1 - Math.exp(-6 * dt);
            e.vx += (tvx - e.vx) * kk; e.vy += (tvy - e.vy) * kk;
            e.kx *= kd; e.ky *= kd;
            b.setVelocity(e.vx + e.kx, e.vy + e.ky);

            // Separation from neighbours (positional, soft) — grid query, no allocation
            const near = this.queryCircle(e.x, e.y, def.radius + 6, this.queryOut);
            for (let j = 0; j < near.length; j++) {
                const o = near[j];
                if (o === e || o.pid < e.pid) continue; // each pair once
                const sx = o.x - e.x, sy = o.y - e.y;
                const md = def.radius + o.def.radius - 2;
                const d2 = sx * sx + sy * sy;
                if (d2 >= md * md) continue;
                const d = Math.sqrt(d2) || 0.01;
                const push = (md - d) * 0.35;
                const nxn = d > 0.01 ? sx / d : Math.random() - 0.5, nyn = d > 0.01 ? sy / d : Math.random() - 0.5;
                const me = MASS[e.kind] || 1, mo = MASS[o.kind] || 1, tot = me + mo;
                e.x -= nxn * push * (mo / tot) * 2; e.y -= nyn * push * (mo / tot) * 2;
                o.x += nxn * push * (me / tot) * 2; o.y += nyn * push * (me / tot) * 2;
            }

            // Player overlap (push enemy out; player gets nudged a little) + contact damage
            const minD = def.radius + PLAYER.radius;
            if (dist < minD && !p.dead) {
                const o = minD - dist;
                const nx = dx / dist, ny = dy / dist;
                e.x -= nx * o * 0.75; e.y -= ny * o * 0.75;
                if (!g.ended) { p.sprite.x += nx * o * 0.25; p.sprite.y += ny * o * 0.25; }
            }
            if (dist < minD + 6 && time >= e.contactReady && !g.ended) {
                e.contactReady = time + CONTACT_CD;
                if (p.hurt(def.damage, e.x, e.y, time)) {
                    e.kx -= (dx / dist) * 120; e.ky -= (dy / dist) * 120; // recoil after biting
                    g.hitstop(45);
                }
            }

            // Facing (smooth turn toward movement) + shamble sway
            const mvx = e.vx + e.kx * 0.2, mvy = e.vy + e.ky * 0.2;
            const face = dist < 160 ? Math.atan2(dy, dx) : Math.atan2(mvy, mvx);
            e.baseRot = (e.baseRot === undefined ? face : e.baseRot + Phaser.Math.Angle.Wrap(face - e.baseRot) * Math.min(1, dt * 7));
            const sway = e.kind === 'zombie' ? 0.16 : e.kind === 'brute' ? 0.09 : 0.05;
            e.rotation = e.baseRot + Math.sin(time * 0.0045 + e.phase) * sway;
            e.animD += speed * dt;
            const fc = this.frames[e.kind];
            if (fc > 1) { const f = Math.floor(e.animD / ANIM_STEP[e.kind]) % fc; if (e._f !== f) { e._f = f; e.setFrame(f); } }

            // Groans / rattles with distance attenuation
            e.groanT -= delta;
            if (e.groanT <= 0) {
                e.groanT = 5000 + Math.random() * 7000;
                if (dist < 760 && time > this.groanCooldown) {
                    this.groanCooldown = time + 280;
                    const vol = 0.45 * (1 - dist / 760) + 0.04;
                    const key = e.kind === 'skeleton' ? 'sfx_skeleton_rattle' : (Math.random() < 0.5 ? 'sfx_zombie_groan_1' : 'sfx_zombie_groan_2');
                    sfx(key, { volume: vol, detune: 300, rate: e.kind === 'brute' ? 0.7 : 1 });
                }
            }
            this._attach(e, time);
        }
    }

    _attach(e, time) {
        const flashing = time < e.flashUntil;
        if (flashing !== e._flashing) {
            e._flashing = flashing;
            if (flashing) { e.setTint(0xffffff); e.setTintMode(Phaser.TintModes.FILL); }
            else { e.clearTint(); e.setTintMode(Phaser.TintModes.MULTIPLY); }
        }
        e.setDepth(ySortDepth(e.y));
        const r = e.rotation, s = e.scale / (e.def.scale || 1);
        const eo = e.def.radius * 0.55;
        e.eyes.setPosition(e.x + Math.cos(r) * eo, e.y + Math.sin(r) * eo).setRotation(r);
        e.eyes.setAlpha(this.eyeAlpha * e.alpha * (e.st === RISING ? 0.7 : 0.85));
        e.shadow.setPosition(e.x, e.y + e.def.radius * 0.7).setAlpha(e.alpha * 0.8).setScale((e.def.radius / 14) * s);
    }

    destroy() {
        for (const e of this.pool) { e.eyes.destroy(); e.shadow.destroy(); }
    }
}

export const ENEMY_STATE = { RISING, CHASE, DEAD, CRUMBLE };

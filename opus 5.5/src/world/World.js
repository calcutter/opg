// Builds the playable world (tilemap, obstacles, decorations, roof/canopy fading) from MapData.
import Phaser from 'phaser';
import { DEPTH, TILE, ySortDepth } from '../game/constants.js';
import { makeRng } from '../game/rng.js';
import { makeBuildingTexture } from '../gfx/textures.js';
import { placeholderBuilding } from './placeholders.js';
import { GroundBaker } from './GroundBaker.js';

const FADE_ALPHA = 0.35;
const FADE_SPEED = 6; // alpha units per second
const BUCKET = 192;
const WATER_MS = 450;

function ensureShadowTextures(scene) {
    if (!scene.textures.exists('world_shadow_blob')) {
        const c = document.createElement('canvas'); c.width = 128; c.height = 128;
        const g = c.getContext('2d');
        const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
        gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
        scene.textures.addCanvas('world_shadow_blob', c);
    }
    if (!scene.textures.exists('world_shadow_box')) {
        const c = document.createElement('canvas'); c.width = 96; c.height = 96;
        const g = c.getContext('2d');
        g.translate(-1000, 0);
        g.shadowColor = 'rgba(0,0,0,0.8)'; g.shadowBlur = 12; g.shadowOffsetX = 1000;
        g.fillStyle = '#000'; g.fillRect(1018, 18, 60, 60);
        scene.textures.addCanvas('world_shadow_box', c);
    }
}

export class World {
    /**
     * @param {Phaser.Scene} scene
     * @param {object} mapData result of generateMap(seed)
     */
    constructor(scene, mapData) {
        this.scene = scene;
        this.map = mapData;
        const T = (this.tileSize = mapData.tileSize);
        const C = (this.cols = mapData.cols), R = (this.rows = mapData.rows);
        this.bounds = { x: 0, y: 0, w: C * T, h: R * T };
        this.playerSpawn = { ...mapData.playerSpawn };
        this.crates = mapData.crates;
        this.blocked = mapData.blocked;
        this._objs = [];
        this._colliders = [];
        this.destroyed = false;
        this._rng = makeRng((mapData.seed ^ 0x51ed27) >>> 0);

        scene.physics.world.setBounds(0, 0, this.bounds.w, this.bounds.h);
        scene.cameras.main.setBounds(0, 0, this.bounds.w, this.bounds.h);
        ensureShadowTextures(scene);

        this.obstacles = scene.physics.add.staticGroup();
        const t0 = performance.now();
        this._buildGround();
        const t1 = performance.now();
        this._buildStaticBodies();
        const t2 = performance.now();
        this._buildDecor();
        const t3 = performance.now();
        this._buildSpawnGrid();
        this.buildTimes = { ground: t1 - t0, bodies: t2 - t1, decor: t3 - t2, grid: performance.now() - t3 };
    }

    // ------------------------------------------------------------ building
    _add(o) { this._objs.push(o); return o; }

    _buildGround() {
        const { cols: C, rows: R, tileSize: T, map } = this;
        const data = new Array(R);
        for (let y = 0; y < R; y++) data[y] = Array.from(map.ground.subarray(y * C, (y + 1) * C));
        // Logical tilemap (kept for API compatibility / debugging). What is drawn is the baked ground below.
        this.tilemap = this.scene.make.tilemap({ data, tileWidth: T, tileHeight: T });
        const ts = this.tilemap.addTilesetImage('tiles', 'tiles', T, T, 0, 0);
        this.groundLayer = this.tilemap.createLayer(0, ts, 0, 0).setDepth(DEPTH.GROUND).setVisible(false);

        // Animated water lives in its own layer *under* the baked ground (which is transparent over the stream
        // with soft, curvy banks). Water tiles extend one cell under the banks so the curves never show a gap.
        const isW = (g) => g === TILE.WATER0 || g === TILE.WATER1;
        const wdata = new Array(R);
        let any = false;
        for (let y = 0; y < R; y++) {
            const row = (wdata[y] = new Array(C).fill(-1));
            for (let x = 0; x < C; x++) {
                let w = false;
                for (let yy = Math.max(0, y - 1); yy <= Math.min(R - 1, y + 1) && !w; yy++)
                    for (let xx = Math.max(0, x - 1); xx <= Math.min(C - 1, x + 1); xx++) if (isW(map.ground[yy * C + xx])) { w = true; break; }
                if (w) { row[x] = TILE.WATER0; any = true; } // same frame everywhere: water tiles are seamless
            }
        }
        this._waterTiles = [];
        if (any) {
            this.waterMap = this.scene.make.tilemap({ data: wdata, tileWidth: T, tileHeight: T });
            const wts = this.waterMap.addTilesetImage('tiles', 'tiles', T, T, 0, 0);
            this.waterLayer = this.waterMap.createLayer(0, wts, 0, 0).setDepth(DEPTH.GROUND - 1);
            for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) if (wdata[y][x] >= 0) this._waterTiles.push(this.waterLayer.getTileAt(x, y));
        }
        this._waterT = 0;
        this.ground = new GroundBaker(this.scene, map, { depth: DEPTH.GROUND });
    }

    _body(x, y, w, h, kind, blocksShots = true) {
        const z = new Phaser.GameObjects.Zone(this.scene, x, y, w, h);
        z.opgKind = kind; z.blocksShots = blocksShots;
        this.obstacles.add(z);
        return z;
    }
    _circle(x, y, r, kind, blocksShots = true) {
        const z = this._body(x, y, r * 2, r * 2, kind, blocksShots);
        z.body.setCircle(r, 0, 0);
        return z;
    }
    // Greedy rectangle merge over a cell mask -> few static bodies
    _mergeRects(mask, kind, blocksShots) {
        const { cols: C, rows: R, tileSize: T } = this;
        const used = new Uint8Array(C * R);
        for (let y = 0; y < R; y++) {
            for (let x = 0; x < C; x++) {
                const i = y * C + x;
                if (!mask[i] || used[i]) continue;
                let w = 0;
                while (x + w < C && mask[i + w] && !used[i + w]) w++;
                let h = 1;
                outer: while (y + h < R) {
                    for (let k = 0; k < w; k++) { const j = (y + h) * C + x + k; if (!mask[j] || used[j]) break outer; }
                    h++;
                }
                for (let yy = y; yy < y + h; yy++) for (let k = 0; k < w; k++) used[yy * C + x + k] = 1;
                this._body((x + w / 2) * T, (y + h / 2) * T, w * T, h * T, kind, blocksShots);
            }
        }
    }

    _buildStaticBodies() {
        const { map, cols: C, rows: R } = this;
        const N = C * R;
        const cliff = new Uint8Array(N);
        for (let i = 0; i < N; i++) { const g = map.ground[i]; if ((g === TILE.CLIFF0 || g === TILE.CLIFF1) && !map.water[i]) cliff[i] = 1; }
        this._mergeRects(cliff, 'cliff', true);
        this._mergeRects(map.water, 'water', false);
        for (const b of map.buildings) this._body(b.x + b.w / 2, b.y + b.h / 2, b.w, b.h, 'building', true);
        for (const t of map.trees) this._circle(t.x, t.y, 12 * t.scale, 'tree', true);
        for (const r of map.rocks) {
            if (r.kind === 'boulder') this._circle(r.x, r.y, 36 * r.scale, 'boulder', true);
            else if (r.kind === 'rock') this._circle(r.x, r.y, 13 * r.scale, 'rock', true);
            else this._body(r.x, r.y + 8, 24 * r.scale, 14, 'grave', true);
        }
        if (map.well) this._circle(map.well.x, map.well.y, 30, 'well', true);
        for (const t of map.torches) this._circle(t.x, t.y + 8, 6, 'torch', false);
        const T = this.tileSize;
        for (const f of map.fences) {
            if (f.horizontal) this._body(f.x - T / 2 + (f.length * T) / 2, f.y + 4, f.length * T, 14, 'fence', false);
            else this._body(f.x, f.y - T / 2 + (f.length * T) / 2, 14, f.length * T, 'fence', false);
        }
        this.obstacles.refresh();
    }

    _buildDecor() {
        const s = this.scene, map = this.map, rng = this._rng, T = this.tileSize;
        const add = (o) => this._add(o);
        this._fadeItems = [];
        this._buckets = new Map();
        this._active = [];
        this._frame = 0;

        // bridges (planks over the water)
        for (const b of map.bridges) {
            for (let y = b.y; y < b.y + b.h; y += T) for (let x = b.x; x < b.x + b.w; x += T) {
                const im = add(s.add.image(x + T / 2, y + T / 2, 'bridge').setDepth(DEPTH.DECAL));
                if (b.vertical) im.setAngle(90);
            }
            // soft shadow cast on the water below the bridge
            add(s.add.image(b.x + b.w / 2, b.y + b.h + 4, 'world_shadow_box').setDisplaySize(b.w, 22).setAlpha(0.35).setDepth(DEPTH.SHADOW));
        }

        // buildings: shadow, dark base (walls/interior seen when the roof fades), roof
        for (const b of map.buildings) {
            add(s.add.image(b.x + b.w / 2 + 12, b.y + b.h / 2 + 14, 'world_shadow_box')
                .setDisplaySize(b.w * 1.25 + 24, b.h * 1.25 + 24).setAlpha(0.55).setDepth(DEPTH.SHADOW));
            add(s.add.rectangle(b.x + b.w / 2, b.y + b.h / 2, b.w, b.h, 0x2b221c).setStrokeStyle(4, 0x1a1410)
                .setDepth(ySortDepth(b.y + b.h)));
            const key = `bld_${b.kind}_${b.w}x${b.h}_${b.roof}`;
            let k = s.textures.exists(key) ? key : makeBuildingTexture(s, key, b.w, b.h, b.kind, b.roof);
            if (!k || !s.textures.exists(k)) k = placeholderBuilding(s, key, b.w, b.h, b.kind, b.roof);
            const roof = add(s.add.image(b.x + b.w / 2, b.y + b.h, k).setOrigin(0.5, 1).setDepth(DEPTH.CANOPY + (b.y + b.h) / 10));
            const top = b.y + b.h - roof.displayHeight;
            this._addFade(roof, 'rect', b.x + b.w / 2 - roof.displayWidth / 2 - 6, top - 6, roof.displayWidth + 12, roof.displayHeight + 12);
        }

        // trees
        for (const t of map.trees) {
            const sc = t.scale;
            add(s.add.image(t.x + 16 * sc, t.y + 12 * sc, 'world_shadow_blob')
                .setDisplaySize(150 * sc, 110 * sc).setAlpha(t.kind === 'pine' ? 0.42 : 0.36).setDepth(DEPTH.SHADOW));
            add(s.add.image(t.x, t.y, 'tree_trunk').setScale(sc).setDepth(ySortDepth(t.y)));
            const cy = t.y - 30 * sc;
            const base = t.kind === 'pine' ? 'tree_pine' : 'tree_oak';
            const alt = base + '2';
            const tex = rng.chance(0.5) && s.textures.exists(alt) ? alt : base;
            const can = add(s.add.image(t.x, cy, tex).setScale(sc).setAngle(rng.float(-8, 8))
                .setDepth(DEPTH.CANOPY + t.y / 10).setFlipX(rng.chance(0.5)));
            const shade = 0xff - rng.int(0, 28);
            can.setTint((shade << 16) | (0xff << 8) | shade); // slight hue variety (multiplied)
            this._addFade(can, 'circle', t.x, cy, 0, 0, 62 * sc);
        }

        for (const sh of map.shrubs) {
            add(s.add.image(sh.x, sh.y, 'shrub').setScale(sh.scale).setDepth(ySortDepth(sh.y + 10 * sh.scale)).setFlipX(rng.chance(0.5)));
        }
        for (const r of map.rocks) {
            if (r.kind === 'boulder') {
                add(s.add.image(r.x + 10, r.y + 12, 'world_shadow_blob').setDisplaySize(100 * r.scale, 70 * r.scale).setAlpha(0.45).setDepth(DEPTH.SHADOW));
                add(s.add.image(r.x, r.y, 'boulder').setScale(r.scale).setDepth(ySortDepth(r.y + 24 * r.scale)).setFlipX(rng.chance(0.5)));
            } else if (r.kind === 'rock') {
                add(s.add.image(r.x, r.y, 'rock').setScale(r.scale).setDepth(ySortDepth(r.y + 10 * r.scale)).setFlipX(rng.chance(0.5)));
            } else {
                add(s.add.image(r.x + 4, r.y + 14, 'world_shadow_blob').setDisplaySize(34, 16).setAlpha(0.45).setDepth(DEPTH.SHADOW));
                add(s.add.image(r.x, r.y, 'grave').setScale(r.scale).setDepth(ySortDepth(r.y + 14)).setAngle(rng.float(-5, 5)));
            }
        }
        if (map.well) {
            add(s.add.image(map.well.x + 8, map.well.y + 12, 'world_shadow_blob').setDisplaySize(90, 70).setAlpha(0.45).setDepth(DEPTH.SHADOW));
            add(s.add.image(map.well.x, map.well.y, 'well').setDepth(ySortDepth(map.well.y + 24)));
        }
        for (const f of map.fences) {
            for (let k = 0; k < f.length; k++) {
                const x = f.horizontal ? f.x + k * T : f.x, y = f.horizontal ? f.y : f.y + k * T;
                add(s.add.image(x, y, f.horizontal ? 'fence_h' : 'fence_v').setDepth(ySortDepth(y + 8)));
            }
        }

        // torches
        const flameTex = s.textures.exists('torch_flame') ? s.textures.get('torch_flame') : null;
        this._flameFrames = flameTex && flameTex.has(1) ? 2 : 1;
        this.torches = map.torches.map((t) => {
            const post = add(s.add.image(t.x, t.y + 14, 'torch').setOrigin(0.5, 1).setDepth(ySortDepth(t.y + 14)));
            const flame = add(s.add.sprite(t.x, t.y + 14 - post.displayHeight + 6, 'torch_flame', 0).setOrigin(0.5, 0.85)
                .setDepth(ySortDepth(t.y + 14) + 0.05));
            return { x: t.x, y: t.y, sprite: post, flame, next: rng.float(0, 200), phase: rng.float(0, 6.28) };
        });
    }

    _addFade(obj, shape, x, y, w, h, r = 0) {
        const it = { obj, shape, x, y, w, h, r2: r * r, hit: -1, active: false };
        let x0, y0, x1, y1;
        if (shape === 'circle') { x0 = x - r; y0 = y - r; x1 = x + r; y1 = y + r; } else { x0 = x; y0 = y; x1 = x + w; y1 = y + h; }
        const bx0 = Math.floor(x0 / BUCKET), by0 = Math.floor(y0 / BUCKET), bx1 = Math.floor(x1 / BUCKET), by1 = Math.floor(y1 / BUCKET);
        for (let by = by0; by <= by1; by++) for (let bx = bx0; bx <= bx1; bx++) {
            const key = by * 1024 + bx;
            let arr = this._buckets.get(key);
            if (!arr) this._buckets.set(key, (arr = []));
            arr.push(it);
        }
        this._fadeItems.push(it);
    }

    _buildSpawnGrid() {
        const { cols: C, rows: R, map } = this, T = this.tileSize, N = C * R;
        const obst = new Uint8Array(N);
        const cellOf = (x, y) => Math.floor(y / T) * C + Math.floor(x / T);
        for (let i = 0; i < N; i++) obst[i] = map.blocked[i];
        for (const r of map.rocks) obst[cellOf(r.x, r.y)] = 1;
        for (const t of map.torches) obst[cellOf(t.x, t.y)] = 1;
        for (const c of map.crates) obst[cellOf(c.x, c.y)] = 1;
        this.spawnOk = new Uint8Array(N);
        this._spawnList = [];
        for (let y = 1; y < R - 1; y++) for (let x = 1; x < C - 1; x++) {
            const i = y * C + x;
            if (obst[i] || (map.reachable && !map.reachable[i])) continue;
            let ok = 1;
            for (let yy = y - 1; yy <= y + 1 && ok; yy++) for (let xx = x - 1; xx <= x + 1; xx++) if (obst[yy * C + xx]) { ok = 0; break; }
            if (ok) { this.spawnOk[i] = 1; this._spawnList.push(i); }
        }
    }

    // ------------------------------------------------------------ public API
    /** Adds an Arcade collider between obj/group and all static obstacles. Returns the Collider. */
    collide(objOrGroup, callback, processCallback, context) {
        const col = this.scene.physics.add.collider(objOrGroup, this.obstacles, callback, processCallback, context);
        this._colliders.push(col);
        return col;
    }

    /** True if the tile under (x,y) px is inside the map and not blocked. */
    isWalkable(x, y) {
        const T = this.tileSize;
        const tx = Math.floor(x / T), ty = Math.floor(y / T);
        if (tx < 0 || ty < 0 || tx >= this.cols || ty >= this.rows) return false;
        return this.blocked[ty * this.cols + tx] === 0;
    }

    /** True if the tile under (x,y) is stream water (not bridge). */
    isWater(x, y) {
        const T = this.tileSize;
        const tx = Math.floor(x / T), ty = Math.floor(y / T);
        if (tx < 0 || ty < 0 || tx >= this.cols || ty >= this.rows) return false;
        return this.map.water[ty * this.cols + tx] === 1;
    }

    /** Random point on a clear, reachable tile. rng: optional {next()} (e.g. makeRng), defaults to Math.random. */
    randomWalkablePoint(rng) {
        const rnd = rng ? () => rng.next() : Math.random;
        const T = this.tileSize;
        const i = this._spawnList[Math.floor(rnd() * this._spawnList.length)];
        return { x: (i % this.cols + 0.2 + rnd() * 0.6) * T, y: (Math.floor(i / this.cols) + 0.2 + rnd() * 0.6) * T };
    }

    /** Random point in the ring [minR,maxR] around (cx,cy) on a clear tile (no obstacle within 1 tile). {x,y}|null */
    findSpawnPoint(cx, cy, minR, maxR, tries = 20) {
        const T = this.tileSize, C = this.cols, R = this.rows;
        const a2 = minR * minR, b2 = maxR * maxR;
        for (let k = 0; k < tries; k++) {
            const ang = Math.random() * Math.PI * 2;
            const r = Math.sqrt(a2 + Math.random() * (b2 - a2));
            const x = cx + Math.cos(ang) * r, y = cy + Math.sin(ang) * r;
            const tx = Math.floor(x / T), ty = Math.floor(y / T);
            if (tx < 0 || ty < 0 || tx >= C || ty >= R) continue;
            if (this.spawnOk[ty * C + tx]) return { x, y };
        }
        return null;
    }

    /** Call every frame. px/py = player position (for roof/canopy fading). */
    update(time, delta, px, py) {
        if (this.destroyed) return;
        // water animation
        this._waterT += delta;
        if (this._waterT >= WATER_MS) {
            this._waterT -= WATER_MS;
            if (this._waterT > WATER_MS) this._waterT = 0;
            const W0 = TILE.WATER0, W1 = TILE.WATER1;
            for (const t of this._waterTiles) t.index = t.index === W0 ? W1 : W0;
        }
        // torch flames
        for (const t of this.torches) {
            t.next -= delta;
            if (t.next <= 0) {
                t.next = 90 + Math.random() * 110;
                if (this._flameFrames > 1) t.flame.setFrame(t.flame.frame.name === 0 ? 1 : 0);
                const sc = 0.9 + Math.random() * 0.22;
                t.flame.setScale(sc * (0.95 + Math.random() * 0.1), sc);
            }
        }
        // fading
        if (px === undefined) return;
        const f = ++this._frame;
        const arr = this._buckets.get(Math.floor(py / BUCKET) * 1024 + Math.floor(px / BUCKET));
        if (arr) {
            for (let k = 0; k < arr.length; k++) {
                const it = arr[k];
                let inside;
                if (it.shape === 'circle') { const dx = px - it.x, dy = py - it.y; inside = dx * dx + dy * dy < it.r2; }
                else inside = px >= it.x && px <= it.x + it.w && py >= it.y && py <= it.y + it.h;
                if (inside) { it.hit = f; if (!it.active) { it.active = true; this._active.push(it); } }
            }
        }
        const step = (FADE_SPEED * delta) / 1000;
        for (let k = this._active.length - 1; k >= 0; k--) {
            const it = this._active[k], o = it.obj;
            if (it.hit === f) { o.alpha = Math.max(FADE_ALPHA, o.alpha - step); }
            else {
                o.alpha = Math.min(1, o.alpha + step);
                if (o.alpha >= 1) { it.active = false; this._active[k] = this._active[this._active.length - 1]; this._active.pop(); }
            }
        }
    }

    destroy() {
        if (this.destroyed) return;
        this.destroyed = true;
        for (const c of this._colliders) c.destroy();
        this._colliders.length = 0;
        this._waterTiles = [];
        for (const o of this._objs) o.destroy();
        this._objs.length = 0;
        if (this.obstacles) { this.obstacles.clear(true, true); this.obstacles.destroy(); }
        if (this.ground) this.ground.destroy();
        if (this.waterMap) this.waterMap.destroy();
        if (this.tilemap) this.tilemap.destroy();
        this._fadeItems = []; this._buckets.clear(); this._active = [];
        this.torches = [];
    }
}

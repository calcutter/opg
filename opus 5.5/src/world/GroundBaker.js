// Organic ground renderer.
// The logical tilemap (MapData.ground) stays the source of truth, but what the player sees is baked into
// 512 px chunk textures: every ground "family" (sand, grass, forest floor, dirt, mud, gravel, cobbles, cliff)
// gets a soft, noise-wobbled mask derived from a Gaussian-smoothed cell indicator, layers are composited in
// priority order (Canvas2D, one scratch canvas), decals are scattered on top, and the result is copied into a
// pooled DynamicTexture. Water cells stay transparent so an animated water tile layer underneath shows through.
//
// Chunks are streamed around the main camera (baked on demand, LRU-evicted), so GPU memory stays at roughly
// (visible chunks + 1 ring) × 1 MB instead of a full 5760×3648 bake (84 MB).
import Phaser from 'phaser';
import { TILE, DEPTH } from '../game/constants.js';
import { buildCliffRock } from '../gfx/tiles.js';
import { buildGroundDecals } from '../gfx/groundDecals.js';

export const FAM = { WATER: 0, SAND: 1, GRASS: 2, DARK: 3, DIRT: 4, MUD: 5, GRAVEL: 6, STONE: 7, CLIFF: 8 };
const NF = 9;
export const CHUNK = 512; // px per chunk side
const SP = 4; // mask sample spacing (px); TILE_SIZE and CHUNK must be multiples
const PAD = 4; // chunks overlap their neighbours by PAD px on each side (hides filtering seams)
const CW = CHUNK + 2 * PAD; // baked canvas / texture side
const SN = CW / SP + 2; // samples per side incl. 1 sample padding on each side
const TONE = 32; // colour-variation sample spacing (world aligned)
const TN = Math.ceil(CW / TONE) + 3;
const SHARP = 34;
const SLICE_ROWS = 44; // mask sample rows per frame for background (prefetch) bakes
const WARP = 16; // px of domain warp applied to all family borders // softmax sharpness: higher = crisper family borders

// sigma: smoothing radius (px) of the family's cell indicator; amp: noise wobble; bias: grow (+) / shrink (−).
const FP = [
    /* WATER  */ { sig: 30, amp: 0.40, bias: 0.0, wob: 1.5, smooth: 1 },
    /* SAND   */ { sig: 26, amp: 0.36, bias: -0.02, smooth: 1 },
    /* GRASS  */ { sig: 22, amp: 0.26, bias: 0.03 },
    /* DARK   */ { sig: 30, amp: 0.5, bias: 0.0 },
    /* DIRT   */ { sig: 20, amp: 0.26, bias: -0.01 },
    /* MUD    */ { sig: 22, amp: 0.30, bias: -0.02 },
    /* GRAVEL */ { sig: 20, amp: 0.30, bias: -0.04 },
    /* STONE  */ { sig: 14, amp: 0.14, bias: 0.04, crisp: 1, smooth: 1 },
    /* CLIFF  */ { sig: 28, amp: 0.5, bias: 0.0, crisp: 2, wob: 2 }
];

for (const p of FP) { p.wob = p.wob || 1; p.smooth = p.smooth ? 1 : 0; p.crisp = p.crisp || 0; }

const TILE_FAM = new Uint8Array(32).fill(FAM.GRASS);
TILE_FAM[TILE.WATER0] = TILE_FAM[TILE.WATER1] = FAM.WATER;
TILE_FAM[TILE.SAND0] = FAM.SAND;
TILE_FAM[TILE.GRASS_DARK0] = TILE_FAM[TILE.GRASS_DARK1] = FAM.DARK;
TILE_FAM[TILE.DIRT0] = TILE_FAM[TILE.DIRT1] = TILE_FAM[TILE.DIRT2] = FAM.DIRT;
TILE_FAM[TILE.MUD0] = FAM.MUD;
TILE_FAM[TILE.GRAVEL0] = FAM.GRAVEL;
TILE_FAM[TILE.STONE0] = TILE_FAM[TILE.STONE1] = FAM.STONE;
TILE_FAM[TILE.CLIFF0] = TILE_FAM[TILE.CLIFF1] = FAM.CLIFF;

// Tiles used when a family spills into a neighbouring cell of another family.
const SPILL = [
    [], [TILE.SAND0], [TILE.GRASS0, TILE.GRASS2, TILE.GRASS0, TILE.GRASS1], [TILE.GRASS_DARK0, TILE.GRASS_DARK1],
    [TILE.DIRT0, TILE.DIRT1, TILE.DIRT0], [TILE.MUD0], [TILE.GRAVEL0], [TILE.STONE0, TILE.STONE1], []
];

// ------------------------------------------------------------------ noise (world space, deterministic)
function hash3(x, y, s) {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}
function vnoise(x, y, s) {
    const ix = Math.floor(x), iy = Math.floor(y);
    let fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = hash3(ix, iy, s), b = hash3(ix + 1, iy, s), c = hash3(ix, iy + 1, s), d = hash3(ix + 1, iy + 1, s);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
// Periodic value noise (lattice of n cells wraps), used to build the edge-wobble table.
function pnoise(u, v, n, s) {
    const x = u * n, y = v * n;
    const ix = Math.floor(x), iy = Math.floor(y);
    let fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const x0 = ((ix % n) + n) % n, y0 = ((iy % n) + n) % n, x1 = (x0 + 1) % n, y1 = (y0 + 1) % n;
    const a = hash3(x0, y0, s), b = hash3(x1, y0, s), c = hash3(x0, y1, s), d = hash3(x1, y1, s);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
// Edge-wobble noise table: NTS×NTS entries, one per mask sample (SP px), wrapping every NTS·SP = 1024 px.
// Values are centred on 0 (≈ −1..1). Families read it at different offsets so their wobbles are independent.
const NTS = 256;
// Two tables: [0] rough (3 octaves, for rock / forest floor / paths), [1] smooth (2 octaves, for banks).
let NOISE = null;
function noiseTables() {
    if (NOISE) return NOISE;
    NOISE = [new Float32Array(NTS * NTS), new Float32Array(NTS * NTS)];
    for (let y = 0; y < NTS; y++) for (let x = 0; x < NTS; x++) {
        const u = (x + 0.5) / NTS, v = (y + 0.5) / NTS;
        const a = pnoise(u, v, 16, 1), b = pnoise(u, v, 44, 2), c = pnoise(u, v, 120, 3);
        NOISE[0][y * NTS + x] = (0.54 * a + 0.32 * b + 0.14 * c - 0.5) * 2.5;
        NOISE[1][y * NTS + x] = (0.7 * a + 0.3 * b - 0.5) * 2.5;
    }
    return NOISE;
}

// erf approximation (Abramowitz-Stegun 7.1.26)
function erf(x) {
    const s = x < 0 ? -1 : 1; x = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * x);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return s * y;
}
const Phi = (x) => 0.5 * (1 + erf(x / Math.SQRT2));

function canvas(w, h, readback = false) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    return [c, c.getContext('2d', readback ? { willReadFrequently: true } : undefined)];
}

function gpuCopy(src) {
    const [c, ctx] = canvas(src.width, src.height);
    ctx.drawImage(src, 0, 0);
    return c;
}

// Shared (per TextureManager) static resources: cliff rock, decals.
function sharedAssets(scene) {
    const tm = scene.textures;
    let cache = tm.__opgGround;
    if (!cache) {
        // Procedural canvases are created with willReadFrequently (CPU-backed); copy them into plain canvases
        // so drawImage onto the (GPU-accelerated) chunk canvas does not re-upload them on every call.
        const dec = buildGroundDecals();
        for (const k of Object.keys(dec)) dec[k] = dec[k].map(gpuCopy);
        cache = tm.__opgGround = { cliff: gpuCopy(buildCliffRock(384)), decals: dec, tilesFor: null, tiles: null };
    }
    const src = tm.get('tiles').getSourceImage();
    if (cache.tilesFor !== src) { cache.tilesFor = src; cache.tiles = gpuCopy(src); }
    return cache;
}

export class GroundBaker {
    /**
     * @param {Phaser.Scene} scene
     * @param {object} map MapData
     * @param {{depth?:number}} [opts]
     */
    constructor(scene, map, opts = {}) {
        this.scene = scene;
        this.map = map;
        this.depth = opts.depth ?? DEPTH.GROUND;
        const C = (this.cols = map.cols), R = (this.rows = map.rows), T = (this.T = map.tileSize);
        this.seed = (map.seed >>> 0) % 100000;
        const assets = sharedAssets(scene);
        this.cliff = assets.cliff;
        this.decals = assets.decals;
        this.tilesSrc = assets.tiles;
        this.tilesCols = Math.max(1, Math.floor(this.tilesSrc.width / T));

        // ---- per-cell data
        const N = C * R;
        const fam = (this.fam = new Uint8Array(N));
        for (let i = 0; i < N; i++) fam[i] = TILE_FAM[map.ground[i]] ?? FAM.GRASS;
        const near = (this.near = new Uint16Array(N));
        const uni = (this.uni = new Uint8Array(N));
        for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) {
            let m = 0;
            for (let yy = y - 2; yy <= y + 2; yy++) {
                const cy = yy < 0 ? 0 : yy >= R ? R - 1 : yy;
                for (let xx = x - 2; xx <= x + 2; xx++) {
                    const cx = xx < 0 ? 0 : xx >= C ? C - 1 : xx;
                    m |= 1 << fam[cy * C + cx];
                }
            }
            near[y * C + x] = m;
            uni[y * C + x] = (m & (m - 1)) === 0 ? 1 : 0;
        }
        // tree influence (for leaf litter / needles)
        this.oak = new Uint8Array(N); this.pine = new Uint8Array(N);
        for (const t of map.trees) {
            const tx = Math.floor(t.x / T), ty = Math.floor(t.y / T), arr = t.kind === 'oak' ? this.oak : this.pine;
            for (let yy = ty - 1; yy <= ty + 1; yy++) for (let xx = tx - 1; xx <= tx + 1; xx++) {
                if (xx >= 0 && yy >= 0 && xx < C && yy < R) arr[yy * C + xx] = 1;
            }
        }

        this.nOffX = new Int32Array(NF); this.nOffY = new Int32Array(NF);
        for (let f = 0; f < NF; f++) { this.nOffX[f] = Math.floor(hash3(f, this.seed, 5) * NTS); this.nOffY[f] = Math.floor(hash3(this.seed, f, 6) * NTS); }

        // ---- kernel tables: W[f][k*5 + d+2] = 1-D box-Gaussian overlap of cell offset d for sub-sample k
        const KS = T / SP;
        this.KS = KS;
        this.W = FP.map(({ sig }) => {
            const w = new Float32Array(KS * 5);
            for (let k = 0; k < KS; k++) {
                const p = SP / 2 + k * SP;
                let sum = 0;
                for (let d = -2; d <= 2; d++) { const v = Phi((d * T + T - p) / sig) - Phi((d * T - p) / sig); w[k * 5 + d + 2] = v; sum += v; }
                for (let d = 0; d < 5; d++) w[k * 5 + d] /= sum;
            }
            return w;
        });

        // ---- scratch buffers
        this.wv = new Float32Array(NF * SN * SN);
        this._acc = new Float32Array(NF);
        this._cum = new Float32Array(SN * SN);
        this.LG = Math.ceil(CW / T) + 9;
        this.lf = new Uint8Array(this.LG * this.LG);
        this.uniL = new Uint8Array(this.LG * this.LG);
        this.job = null;
        this.maxBakeMs = 0; this.maxFrameMs = 0; this.lastFrameMs = 0;
        this.LC = Math.ceil(CW / T) + 4; // local cell grid side (with padding)
        this.vis = new Uint8Array(NF * this.LC * this.LC);
        [this.out, this.octx] = canvas(CW, CW);
        [this.layer, this.lctx] = canvas(CW, CW);
        this.masks = [];
        for (let f = 0; f < NF; f++) {
            const [c, ctx] = canvas(SN, SN, true);
            this.masks.push({ c, ctx, img: ctx.createImageData(SN, SN) });
        }
        [this.tone, this.tctx] = canvas(TN, TN, true);
        this.toneImg = this.tctx.createImageData(TN, TN);
        this.octx.imageSmoothingEnabled = this.lctx.imageSmoothingEnabled = true;
        this.cliffPattern = null;

        // scratch texture used to upload the baked canvas into the chunk DynamicTextures
        this._uid = GroundBaker._uid = (GroundBaker._uid || 0) + 1;
        this.scratchKey = `__ground_scratch_${this._uid}`;
        this.scratchTex = scene.textures.addCanvas(this.scratchKey, this.out);

        // ---- chunk bookkeeping
        this.CX = Math.ceil((C * T) / CHUNK);
        this.CY = Math.ceil((R * T) / CHUNK);
        this.chunks = new Map(); // id -> {dt, img, key, last}
        this.pool = [];
        this._frame = 0;
        this.bakeMs = 0; this.bakeCount = 0;
        this.destroyed = false;
        scene.events.on(Phaser.Scenes.Events.PRE_RENDER, this._onPreRender, this);
    }

    // ------------------------------------------------------------------ streaming
    _onPreRender() {
        if (this.destroyed) return;
        const cam = this.scene.cameras.main;
        if (!cam) return;
        const z = cam.zoom || 1;
        const vw = cam.width / z, vh = cam.height / z;
        const x0 = cam.scrollX + cam.width * 0.5 - vw / 2, y0 = cam.scrollY + cam.height * 0.5 - vh / 2;
        this.ensureArea(x0, y0, vw, vh);
    }

    /**
     * Make sure every chunk overlapping the rect is baked (synchronously), and keep prefetching the ring around
     * it in the background: one chunk at a time, its work sliced over several frames (~2-3 ms each on desktop).
     */
    ensureArea(x, y, w, h) {
        const t0 = performance.now();
        const f = ++this._frame;
        const m = 96; // safety margin for camera follow lag
        const cx0 = Math.max(0, Math.floor((x - m) / CHUNK)), cy0 = Math.max(0, Math.floor((y - m) / CHUNK));
        const cx1 = Math.min(this.CX - 1, Math.floor((x + w + m) / CHUNK)), cy1 = Math.min(this.CY - 1, Math.floor((y + h + m) / CHUNK));
        for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
            const id = cy * 1000 + cx;
            const ch = this.chunks.get(id);
            if (ch) { ch.last = f; continue; }
            if (this.job && this.job.id === id) { this._runJob(this.job, SN); this._finishJob(this.job, f); this.job = null; continue; }
            this.job = null; // a visible chunk takes priority; the shared buffers get reused
            const job = this._newJob(cx, cy);
            this._runJob(job, SN);
            this._finishJob(job, f);
        }
        // prefetch ring (time-sliced)
        const px0 = Math.max(0, cx0 - 1), py0 = Math.max(0, cy0 - 1), px1 = Math.min(this.CX - 1, cx1 + 1), py1 = Math.min(this.CY - 1, cy1 + 1);
        let next = null;
        for (let cy = py0; cy <= py1; cy++) for (let cx = px0; cx <= px1; cx++) {
            const ch = this.chunks.get(cy * 1000 + cx);
            if (ch) ch.last = f; else if (!next) next = [cx, cy];
        }
        if (this.job && (this.job.cx < px0 || this.job.cx > px1 || this.job.cy < py0 || this.job.cy > py1)) this.job = null;
        if (!this.job && next) this.job = this._newJob(next[0], next[1]);
        if (this.job) {
            const job = this.job;
            if (job.row < SN) this._runJob(job, SLICE_ROWS);
            else { this._finishJob(job, f); this.job = null; }
        }
        // evict least recently used beyond the cap
        const cap = Math.max(30, (px1 - px0 + 1) * (py1 - py0 + 1) + 4);
        if (this.chunks.size > cap) {
            const list = [...this.chunks.entries()].filter(([, c]) => c.last !== f).sort((a, b) => a[1].last - b[1].last);
            for (let k = 0; k < list.length && this.chunks.size > cap; k++) {
                const [id, c] = list[k];
                this.chunks.delete(id);
                c.img.setVisible(false);
                this.pool.push(c);
            }
        }
        // keep only a few spare textures (e.g. after zooming out and back in)
        while (this.pool.length > 6) this._destroyChunk(this.pool.pop());
        const dt = performance.now() - t0;
        this.lastFrameMs = dt;
        if (dt > this.maxFrameMs && f > 2) this.maxFrameMs = dt;
    }

    /** Bakes every chunk of the map now (e.g. for an overview). */
    bakeAll() {
        this.job = null;
        for (let cy = 0; cy < this.CY; cy++) for (let cx = 0; cx < this.CX; cx++) {
            if (this.chunks.has(cy * 1000 + cx)) continue;
            const job = this._newJob(cx, cy); this._runJob(job, SN); this._finishJob(job, this._frame);
        }
    }

    _newJob(cx, cy) {
        const { cols: C, rows: R, T, fam } = this;
        const X0 = cx * CHUNK - PAD, Y0 = cy * CHUNK - PAD;
        this.wv.fill(0);
        this.vis.fill(0);
        // local copy of the family grid with clamped borders (covers warp + kernel reach)
        const LG = this.LG, lf = this.lf;
        const gx0 = Math.floor(X0 / T) - 4, gy0 = Math.floor(Y0 / T) - 4;
        const uniL = this.uniL, uni = this.uni;
        for (let y = 0; y < LG; y++) {
            let ty = gy0 + y; ty = ty < 0 ? 0 : ty >= R ? R - 1 : ty;
            for (let x = 0; x < LG; x++) {
                let tx = gx0 + x; tx = tx < 0 ? 0 : tx >= C ? C - 1 : tx;
                lf[y * LG + x] = fam[ty * C + tx]; uniL[y * LG + x] = uni[ty * C + tx];
            }
        }
        return { id: cy * 1000 + cx, cx, cy, X0, Y0, gx0, gy0, lcx0: Math.floor(X0 / T) - 2, lcy0: Math.floor(Y0 / T) - 2, row: 0, present: 0, ms: 0 };
    }

    _finishJob(job, frame) {
        const t0 = performance.now();
        this._compose(job);
        let c = this.pool.pop();
        if (!c) {
            const key = `__ground_chunk_${this._uid}_${this._chunkSeq = (this._chunkSeq || 0) + 1}`;
            const dt = this.scene.textures.addDynamicTexture(key, CW, CW);
            const img = this.scene.add.image(0, 0, key).setOrigin(0, 0).setDepth(this.depth);
            c = { key, dt, img, last: frame };
        }
        this.scratchTex.source[0].update();
        c.dt.clear();
        c.dt.stamp(this.scratchKey, undefined, 0, 0, { originX: 0, originY: 0 });
        c.dt.render();
        c.img.setPosition(job.X0, job.Y0).setVisible(true);
        c.last = frame;
        this.chunks.set(job.id, c);
        job.ms += performance.now() - t0;
        this.bakeMs += job.ms; this.bakeCount++;
        if (job.ms > this.maxBakeMs) this.maxBakeMs = job.ms;
    }

    // ------------------------------------------------------------------ composition
    /** Computes family weights for mask sample rows [job.row, job.row + rows). */
    _runJob(job, rows) {
        const t0 = performance.now();
        const { T, wv, vis, lf, LG, W } = this;
        const SS = SN * SN, LC = this.LC, LCC = LC * LC;
        const { X0, Y0, gx0, gy0, lcx0, lcy0 } = job;
        const acc = this._acc;
        const NTB = noiseTables(), NT = NTB[1];
        const nOffX = this.nOffX, nOffY = this.nOffY;
        let present = job.present;
        const j1 = Math.min(SN, job.row + rows);
        for (let j = job.row; j < j1; j++) {
            const py = Y0 - SP + j * SP + SP / 2;
            const ty = Math.floor(py / T);
            const sy = (py - SP / 2) / SP;
            for (let i = 0; i < SN; i++) {
                const px = X0 - SP + i * SP + SP / 2;
                const tx = Math.floor(px / T);
                const s = j * SN + i;
                const lci = (ty - lcy0) * LC + (tx - lcx0);
                const gi = (ty - gy0) * LG + (tx - gx0);
                if (this.uniL[gi]) {
                    const f = lf[gi];
                    wv[f * SS + s] = 1; present |= 1 << f; vis[f * LCC + lci] = 1;
                    continue;
                }
                // domain warp (quantised to the sample grid): borders meander instead of following cell edges
                const sx = (px - SP / 2) / SP;
                const qx = px + Math.round(NT[((sy + 61) & (NTS - 1)) * NTS + ((sx + 17) & (NTS - 1))] * WARP / SP) * SP;
                const qy = py + Math.round(NT[((sy + 133) & (NTS - 1)) * NTS + ((sx + 201) & (NTS - 1))] * WARP / SP) * SP;
                const wtx = Math.floor(qx / T), wkx = ((qx - wtx * T - SP / 2) / SP) * 5 + 2;
                const wty = Math.floor(qy / T), wky = ((qy - wty * T - SP / 2) / SP) * 5 + 2;
                let mask = 0;
                for (let dy = -2; dy <= 2; dy++) {
                    const row = (wty - gy0 + dy) * LG + (wtx - gx0);
                    for (let dx = -2; dx <= 2; dx++) {
                        const f = lf[row + dx];
                        const Wf = W[f];
                        const w = Wf[wkx + dx] * Wf[wky + dy];
                        const bit = 1 << f;
                        if (mask & bit) acc[f] += w; else { mask |= bit; acc[f] = w; }
                    }
                }
                let best = -1e9;
                for (let f = 0; f < NF; f++) {
                    if (!(mask & (1 << f))) continue;
                    const p = FP[f];
                    const nx = (sx + nOffX[f]) & (NTS - 1), ny = (sy + nOffY[f]) & (NTS - 1);
                    // wobble fades out where the family is (almost) absent or fully present, so the result
                    // stays continuous with the uniform fast path above
                    const a = acc[f], fade = a * (1 - a) * 4 * p.wob;
                    const v = a + p.bias + p.amp * NTB[p.smooth][ny * NTS + nx] * (fade > 1 ? 1 : fade);
                    acc[f] = v;
                    if (v > best) best = v;
                }
                let sum = 0;
                for (let f = 0; f < NF; f++) {
                    if (!(mask & (1 << f))) continue;
                    const e = Math.exp((acc[f] - best) * SHARP);
                    acc[f] = e; sum += e;
                }
                for (let f = 0; f < NF; f++) {
                    if (!(mask & (1 << f))) continue;
                    const w = acc[f] / sum;
                    if (w > 0.003) { wv[f * SS + s] = w; present |= 1 << f; vis[f * LCC + lci] = 1; }
                }
            }
        }
        job.row = j1;
        job.present = present;
        job.ms += performance.now() - t0;
    }

    /** Masks, layer compositing, decals and shading for a fully sampled job -> this.out canvas. */
    _compose(job) {
        const { cols: C, rows: R, T, fam, wv } = this;
        const { X0, Y0, lcx0, lcy0, present } = job;
        const SS = SN * SN, LC = this.LC, vis = this.vis;
        const seed = this.seed;

        // ---- masks: alpha of family layer F = sum of weights of land families >= F (top-down cumulative)
        const fams = [];
        for (let f = 1; f < NF; f++) if (present & (1 << f)) fams.push(f);
        const hasWater = !!(present & 1);
        const cum = this._cum; cum.fill(0);
        for (let k = fams.length - 1; k >= 0; k--) {
            const f = fams[k], d = this.masks[f].img.data, base = f * SS;
            const crisp = FP[f].crisp || 0;
            for (let s = 0; s < SS; s++) {
                cum[s] += wv[base + s];
                let a = cum[s] >= 0.999 ? 1 : cum[s];
                if (crisp && a > 0 && a < 1) { const t = Math.min(1, Math.max(0, (a - 0.5) * (1 + crisp) + 0.5)); a = t * t * (3 - 2 * t); }
                d[s * 4 + 3] = a * 255;
            }
            this.masks[f].ctx.putImageData(this.masks[f].img, 0, 0);
        }
        if (hasWater) { // water mask (rgb = dark wet colour, alpha = water weight)
            const d = this.masks[0].img.data;
            for (let s = 0; s < SS; s++) { const o = s * 4; d[o] = 28; d[o + 1] = 22; d[o + 2] = 14; d[o + 3] = wv[s] * 255; }
            this.masks[0].ctx.putImageData(this.masks[0].img, 0, 0);
        }

        const o = this.octx, l = this.lctx;
        o.globalCompositeOperation = 'source-over'; o.globalAlpha = 1;
        o.clearRect(0, 0, CW, CW);
        const MX = -SP, MW = SN * SP; // mask placement
        const tilesSrc = this.tilesSrc, TC = this.tilesCols;
        const lcells = LC * LC;

        for (const f of fams) {
            if (f === FAM.STONE) {
                // thin dark kerb so the cobbles read as laid stones sitting slightly above the ground
                o.globalCompositeOperation = 'source-atop'; o.globalAlpha = 0.4;
                o.drawImage(this.masks[f].c, MX + 2, MX + 3, MW, MW);
                o.globalAlpha = 1; o.globalCompositeOperation = 'source-over';
            }
            if (f === FAM.CLIFF) {
                // soft drop shadow of the cliff onto the ground below/right of it
                o.globalCompositeOperation = 'source-atop'; o.globalAlpha = 0.5;
                o.drawImage(this.masks[f].c, MX + 7, MX + 11, MW, MW);
                o.globalAlpha = 0.3;
                o.drawImage(this.masks[f].c, MX + 14, MX + 20, MW, MW);
                o.globalAlpha = 1; o.globalCompositeOperation = 'source-over';
            }
            l.globalCompositeOperation = 'source-over';
            l.clearRect(0, 0, CW, CW);
            if (f === FAM.CLIFF) {
                if (!this.cliffPattern) this.cliffPattern = l.createPattern(this.cliff, 'repeat');
                l.save(); l.translate(-X0, -Y0); l.fillStyle = this.cliffPattern; l.fillRect(X0, Y0, CW, CW); l.restore();
            } else {
                const vb = f * lcells, spill = SPILL[f];
                for (let ly = 1; ly < LC - 1; ly++) for (let lx = 1; lx < LC - 1; lx++) {
                    const k = vb + ly * LC + lx;
                    if (!(vis[k] | vis[k - 1] | vis[k + 1] | vis[k - LC] | vis[k + LC] | vis[k - LC - 1] | vis[k - LC + 1] | vis[k + LC - 1] | vis[k + LC + 1])) continue;
                    const tx = lcx0 + lx, ty = lcy0 + ly;
                    const dx = tx * T - X0, dy = ty * T - Y0;
                    if (dx >= CW || dy >= CW || dx + T <= 0 || dy + T <= 0) continue;
                    const cxx = tx < 0 ? 0 : tx >= C ? C - 1 : tx, cyy = ty < 0 ? 0 : ty >= R ? R - 1 : ty;
                    const ci = cyy * C + cxx;
                    let t = this.map.ground[ci];
                    if (fam[ci] !== f) t = spill[Math.floor(hash3(tx, ty, 77) * spill.length)];
                    else if (t === TILE.FLOWERS0 || t === TILE.FLOWERS1) t = TILE.GRASS0; // flowers come as scattered decals
                    l.drawImage(tilesSrc, (t % TC) * T, Math.floor(t / TC) * T, T, T, dx, dy, T, T);
                }
            }
            l.globalCompositeOperation = 'destination-in';
            l.drawImage(this.masks[f].c, MX, MX, MW, MW);
            o.drawImage(this.layer, 0, 0);
        }

        // ---- large-scale colour variation (hand-painted feel), clipped to what is drawn
        {
            const d = this.toneImg.data;
            const tgx = Math.floor(X0 / TONE) * TONE - TONE, tgy = Math.floor(Y0 / TONE) * TONE - TONE;
            for (let j = 0; j < TN; j++) for (let i = 0; i < TN; i++) {
                const px = tgx + i * TONE + TONE / 2, py = tgy + j * TONE + TONE / 2;
                const v = (vnoise(px / 340, py / 340, seed + 901) * 0.65 + vnoise(px / 130, py / 130, seed + 902) * 0.35 - 0.5) * 2;
                const q = (j * TN + i) * 4;
                if (v > 0) { d[q] = 196; d[q + 1] = 186; d[q + 2] = 112; d[q + 3] = Math.min(1, v) * 0.2 * 255; }
                else { d[q] = 14; d[q + 1] = 30; d[q + 2] = 22; d[q + 3] = Math.min(1, -v) * 0.26 * 255; }
            }
            this.tctx.putImageData(this.toneImg, 0, 0);
            o.globalCompositeOperation = 'source-atop';
            o.drawImage(this.tone, tgx - X0, tgy - Y0, TN * TONE, TN * TONE);
        }

        // ---- wet, darker bank next to water
        if (hasWater) {
            o.globalCompositeOperation = 'source-atop';
            const mc = this.masks[0].c;
            o.globalAlpha = 0.22;
            for (const [ax, ay] of [[-7, 0], [7, 0], [0, -7], [0, 7], [-5, -5], [5, 5]]) o.drawImage(mc, MX + ax, MX + ay, MW, MW);
            o.globalAlpha = 1;
        }

        // ---- decals
        o.globalCompositeOperation = 'source-atop';
        this._decals(o, X0, Y0, lcx0, lcy0);

        // ---- water: land casts a soft shadow onto the stream (drawn behind = only visible where transparent)
        if (hasWater) {
            const land = this.masks[fams[0]].c; // lowest land layer alpha == total land coverage
            o.globalCompositeOperation = 'destination-over';
            o.globalAlpha = 0.45; o.drawImage(land, MX + 3, MX + 7, MW, MW);
            o.globalAlpha = 0.25; o.drawImage(land, MX + 6, MX + 14, MW, MW);
            o.globalAlpha = 1;
        }
        o.globalCompositeOperation = 'source-over';
    }

    _decals(o, X0, Y0, lcx0, lcy0) {
        const { cols: C, rows: R, T, fam, LC } = this;
        const D = this.decals;
        const put = (arr, h, x, y) => {
            const c = arr[Math.floor(h * arr.length) % arr.length];
            o.drawImage(c, Math.round(x - X0 - c.width / 2), Math.round(y - Y0 - c.height / 2));
        };
        const famAt = (x, y) => (x < 0 || y < 0 || x >= C || y >= R ? FAM.CLIFF : fam[y * C + x]);
        for (let ly = 0; ly < LC; ly++) for (let lx = 0; lx < LC; lx++) {
            const tx = lcx0 + lx, ty = lcy0 + ly;
            if (tx < 0 || ty < 0 || tx >= C || ty >= R) continue;
            const cxp = tx * T, cyp = ty * T;
            if (cxp - 56 > X0 + CW || cyp - 56 > Y0 + CW || cxp + T + 56 < X0 || cyp + T + 56 < Y0) continue;
            const i = ty * C + tx, f = fam[i];
            const h1 = hash3(tx, ty, 11), h2 = hash3(tx, ty, 12), h3 = hash3(tx, ty, 13), h4 = hash3(tx, ty, 14);
            const rx = cxp + 8 + h2 * (T - 16), ry = cyp + 8 + h3 * (T - 16);
            switch (f) {
                case FAM.GRASS: {
                    const t = this.map.ground[i];
                    if (t === TILE.FLOWERS0 || t === TILE.FLOWERS1) {
                        const fl = t === TILE.FLOWERS0 ? D.flowers.slice(0, 2) : D.flowers.slice(2);
                        put(fl, h4, cxp + h1 * T, cyp + h2 * T);
                        if (h3 < 0.7) put(fl, h2, cxp + h4 * T, cyp + h3 * T);
                        if (h1 < 0.4) put(D.tuft, h3, rx, ry);
                    }
                    else if (h1 < 0.2) put(D.tuft, h4, rx, ry);
                    else if (h1 < 0.25) put(D.pebbles, h4, rx, ry);
                    else if (h1 < 0.29) put(D.flowers, h4, rx, ry);
                    else if (h1 < 0.31) put(D.twig, h4, rx, ry);
                    if (this.oak[i] && h4 < 0.5) put(D.leaves, h2, cxp + h3 * T, cyp + h1 * T);
                    else if (this.pine[i] && h4 < 0.35) put(D.needles, h2, cxp + h3 * T, cyp + h1 * T);
                    break;
                }
                case FAM.DARK:
                    if (h1 < 0.4) put(D.needles, h4, rx, ry);
                    else if (h1 < 0.55) put(D.tuftDark, h4, rx, ry);
                    else if (h1 < 0.63) put(D.twig, h4, rx, ry);
                    if (h2 < 0.14) put(D.cone, h4, cxp + h1 * T, cyp + h3 * T);
                    if (this.oak[i] && h3 < 0.4) put(D.leaves, h2, cxp + h4 * T, cyp + h1 * T);
                    break;
                case FAM.DIRT: case FAM.MUD: {
                    if (h1 < 0.2) put(D.pebbles, h4, rx, ry);
                    else if (h1 < 0.36) put(D.wearLight, h4, rx, ry);
                    else if (h1 < 0.5) put(D.wearDark, h4, rx, ry);
                    // grass creeping in from the verges
                    const nb = [[0, -1], [1, 0], [0, 1], [-1, 0]];
                    for (let k = 0; k < 4; k++) {
                        const nf = famAt(tx + nb[k][0], ty + nb[k][1]);
                        if (nf !== FAM.GRASS && nf !== FAM.DARK) continue;
                        const hk = hash3(tx, ty, 20 + k);
                        if (hk > 0.5) continue;
                        const along = 6 + hash3(tx, ty, 30 + k) * (T - 12);
                        const ex = nb[k][0] === 0 ? cxp + along : cxp + (nb[k][0] > 0 ? T - 4 : 4);
                        const ey = nb[k][1] === 0 ? cyp + along : cyp + (nb[k][1] > 0 ? T - 4 : 4);
                        put(nf === FAM.DARK ? D.tuftDark : D.tuft, hk * 2, ex, ey);
                    }
                    break;
                }
                case FAM.STONE:
                    if (h1 < 0.1) put(D.moss, h4, rx, ry);
                    else if (h1 < 0.14) put(D.tuft, h4, rx, ry);
                    break;
                case FAM.SAND:
                    if (h1 < 0.25) put(D.pebblesSand, h4, rx, ry);
                    else if (h1 < 0.31) put(D.twig, h4, rx, ry);
                    else if (h1 < 0.4) put(D.tuftDry, h4, rx, ry);
                    break;
                case FAM.GRAVEL:
                    if (h1 < 0.5) put(D.pebbles, h4, rx, ry);
                    if (h2 < 0.3) put(D.stone, h3, cxp + h4 * T, cyp + h1 * T);
                    break;
                case FAM.CLIFF: {
                    // rugged outcrops along the inner rim, a few deeper in
                    let openX = 0, openY = 0, open = 0;
                    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
                        const nf = famAt(tx + dx, ty + dy);
                        if (nf !== FAM.CLIFF && nf !== FAM.WATER) { open++; openX += dx; openY += dy; }
                    }
                    if (open && h1 < 0.3) put(D.outcrop, h4, cxp + T / 2 - openX * 14 + (h2 - 0.5) * 20, cyp + T / 2 - openY * 14 + (h3 - 0.5) * 20);
                    else if (!open && h1 < 0.06) put(D.outcrop, h4, rx, ry);
                    break;
                }
                default: break;
            }
        }
    }

    _destroyChunk(c) {
        c.img.destroy();
        if (this.scene.textures.exists(c.key)) this.scene.textures.remove(c.key);
    }

    /** Number of chunk textures currently allocated (each CW×CW RGBA ≈ 1.08 MB of GPU memory). */
    get textureCount() { return this.chunks.size + this.pool.length; }

    destroy() {
        if (this.destroyed) return;
        this.destroyed = true;
        this.scene.events.off(Phaser.Scenes.Events.PRE_RENDER, this._onPreRender, this);
        const all = [...this.chunks.values(), ...this.pool];
        this.chunks.clear(); this.pool = [];
        for (const c of all) this._destroyChunk(c);
        if (this.scene.textures.exists(this.scratchKey)) this.scene.textures.remove(this.scratchKey);
    }
}

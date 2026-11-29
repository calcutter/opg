// Procedural alpine village generator. Pure JS (no Phaser), deterministic per seed.
// generateMap(seed) -> MapData (see PLAN.md section 3; extra fields documented at the bottom of this file).
import { makeRng } from '../game/rng.js';
import { MAP_COLS, MAP_ROWS, TILE_SIZE, TILE, CRATE } from '../game/constants.js';

const C = MAP_COLS, R = MAP_ROWS, T = TILE_SIZE, N = C * R;

// terrain kinds (internal)
const K_GRASS = 0, K_CLIFF = 1, K_WATER = 2, K_SAND = 3, K_PLAZA = 4, K_PATH = 5, K_BUILDING = 6,
    K_YARD = 7, K_BRIDGE = 8, K_GRAVEYARD = 9;
// occupants (internal)
const O_NONE = 0, O_TREE = 1, O_BOULDER = 2, O_ROCK = 3, O_FENCE = 4, O_GRAVE = 5, O_WELL = 6, O_TORCH = 7,
    O_SHRUB = 8;

const DARK_T = 1.8; // forest-floor threshold on distance-weighted canopy density
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const tc = (i) => (i + 0.5) * T; // tile centre in px

// ---------------------------------------------------------------- noise
function makeValueNoise(rng, cell) {
    const gw = Math.ceil(C / cell) + 2, gh = Math.ceil(R / cell) + 2;
    const g = new Float32Array(gw * gh);
    for (let i = 0; i < g.length; i++) g[i] = rng.next();
    return (x, y) => {
        const fx = x / cell, fy = y / cell;
        const ix = fx | 0, iy = fy | 0;
        let tx = fx - ix, ty = fy - iy;
        tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
        const o = iy * gw + ix;
        const a = g[o], b = g[o + 1], c = g[o + gw], d = g[o + gw + 1];
        return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
    };
}
function makeField(rng, cells, weights) {
    const fns = cells.map((c) => makeValueNoise(rng, c));
    const f = new Float32Array(N);
    let tw = 0; for (const w of weights) tw += w;
    let min = 1e9, max = -1e9;
    for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) {
        let v = 0;
        for (let k = 0; k < fns.length; k++) v += fns[k](x, y) * weights[k];
        v /= tw; f[y * C + x] = v;
        if (v < min) min = v; if (v > max) max = v;
    }
    const span = max - min || 1;
    for (let i = 0; i < N; i++) f[i] = (f[i] - min) / span; // normalise to 0..1
    return f;
}

// ---------------------------------------------------------------- A* with turn penalty (4-neighbour)
const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
class Heap {
    constructor(cap) { this.k = new Int32Array(cap); this.p = new Float64Array(cap); this.n = 0; }
    push(key, pri) {
        if (this.n >= this.k.length) {
            const k = new Int32Array(this.k.length * 2); k.set(this.k); this.k = k;
            const p = new Float64Array(this.p.length * 2); p.set(this.p); this.p = p;
        }
        let i = this.n++;
        const K = this.k, P = this.p;
        while (i > 0) {
            const pa = (i - 1) >> 1;
            if (P[pa] <= pri) break;
            K[i] = K[pa]; P[i] = P[pa]; i = pa;
        }
        K[i] = key; P[i] = pri;
    }
    pop() {
        const K = this.k, P = this.p;
        const top = K[0];
        const lk = K[--this.n], lp = P[this.n];
        let i = 0;
        for (;;) {
            let c = 2 * i + 1;
            if (c >= this.n) break;
            if (c + 1 < this.n && P[c + 1] < P[c]) c++;
            if (P[c] >= lp) break;
            K[i] = K[c]; P[i] = P[c]; i = c;
        }
        K[i] = lk; P[i] = lp;
        return top;
    }
}
const S = N * 4;
const gScore = new Float64Array(S);
const cameFrom = new Int32Array(S);
const closedStamp = new Int32Array(S);
let stamp = 0;
const heap = new Heap(1 << 15);

// cost: Float32Array per cell (Infinity = impassable). Returns array of cell indices start..goal or null.
function astar(cost, start, goal, turnPenalty = 0.7, minCost = 0.6) {
    stamp++;
    heap.n = 0;
    const gx = goal % C, gy = (goal / C) | 0;
    for (let d = 0; d < 4; d++) {
        const s = start * 4 + d;
        gScore[s] = 0; cameFrom[s] = -1; closedStamp[s] = -stamp; // -stamp = open with valid g
        heap.push(s, 0);
    }
    while (heap.n > 0) {
        const s = heap.pop();
        if (closedStamp[s] === stamp) continue;
        closedStamp[s] = stamp;
        const cell = s >> 2, dir = s & 3;
        if (cell === goal) {
            const out = [];
            let cur = s;
            while (cur !== -1) { const c = cur >> 2; if (out[out.length - 1] !== c) out.push(c); cur = cameFrom[cur]; }
            return out.reverse();
        }
        const x = cell % C, y = (cell / C) | 0;
        const g0 = gScore[s];
        for (let d = 0; d < 4; d++) {
            if (((d + 2) & 3) === dir && cameFrom[s] !== -1) continue; // no U-turn
            const nx = x + DX[d], ny = y + DY[d];
            if (nx < 0 || ny < 0 || nx >= C || ny >= R) continue;
            const nc = ny * C + nx;
            const cc = cost[nc];
            if (cc === Infinity) continue;
            const ns = nc * 4 + d;
            if (closedStamp[ns] === stamp) continue;
            const g = g0 + cc + (d !== dir && cameFrom[s] !== -1 ? turnPenalty : 0);
            if (closedStamp[ns] === -stamp && gScore[ns] <= g) continue;
            gScore[ns] = g; cameFrom[ns] = s; closedStamp[ns] = -stamp;
            heap.push(ns, g + (Math.abs(nx - gx) + Math.abs(ny - gy)) * minCost);
        }
    }
    return null;
}

// ---------------------------------------------------------------- main
export function generateMap(seed) {
    seed = (seed >>> 0);
    const rng = makeRng(seed ^ 0x9e3779b9);

    const kind = new Uint8Array(N);
    const occ = new Uint8Array(N);
    const fenceDir = new Uint8Array(N); // 1 horizontal, 2 vertical
    const bldId = new Int16Array(N).fill(-1);

    const nGround = makeField(rng, [14, 6, 2.5], [0.55, 0.3, 0.15]);
    const nForest = makeField(rng, [11, 4.5], [0.7, 0.3]);
    const nFlower = makeField(rng, [5, 2.2], [0.7, 0.3]);
    const nPath = makeField(rng, [9, 3], [0.6, 0.4]);
    const nCliff = makeField(rng, [6, 2], [0.7, 0.3]);
    const nStream = makeValueNoise(rng, 9);

    const inMap = (x, y) => x >= 0 && y >= 0 && x < C && y < R;
    const edgeDist = (x, y) => Math.min(x, y, C - 1 - x, R - 1 - y);

    // 1. cliff border (2 tiles + organic bumps)
    const cliffT = new Uint8Array(N);
    for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) {
        const i = y * C + x, n = nCliff[i];
        const t = 2 + (n > 0.6 ? 1 : 0) + (n > 0.8 ? 1 : 0);
        cliffT[i] = t;
        if (edgeDist(x, y) < t) kind[i] = K_CLIFF;
    }
    const interior = (x, y, m = 0) => edgeDist(x, y) >= 4 + m;

    // 2. village square
    const cx = (C >> 1) + rng.int(-4, 4), cy = (R >> 1) + rng.int(-3, 3);
    const hw = rng.int(5, 6), hh = rng.int(4, 5);
    const sq = { x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh };
    for (let y = sq.y0; y <= sq.y1; y++) for (let x = sq.x0; x <= sq.x1; x++) {
        const corner = (x === sq.x0 || x === sq.x1) && (y === sq.y0 || y === sq.y1);
        if (!corner) kind[y * C + x] = K_PLAZA;
    }
    const wellCell = (cy - 2) * C + cx;
    occ[wellCell] = O_WELL;
    const spawnCell = (cy + 1) * C + cx;

    // 3. stream top -> bottom, on one side of the square
    const side = rng.chance(0.5) ? 1 : -1;
    const baseX = cx + side * rng.int(18, 25);
    const a1 = rng.float(2.5, 5), f1 = rng.float(0.07, 0.12), p1 = rng.float(0, 6.28);
    const a2 = rng.float(1, 2.2), f2 = rng.float(0.18, 0.3), p2 = rng.float(0, 6.28);
    const streamL = new Int16Array(R), streamR = new Int16Array(R);
    for (let y = 0; y < R; y++) {
        let c = baseX + a1 * Math.sin(y * f1 + p1) + a2 * Math.sin(y * f2 + p2) + (nStream(y, 3) - 0.5) * 4;
        const minOff = Math.max(hw, 6) + 8;
        if ((c - cx) * side < minOff) c = cx + side * minOff;
        c = clamp(c, 10, C - 11);
        const w = nStream(y * 0.5, 11) > 0.55 ? 3 : 2;
        const l = Math.round(c - w / 2);
        streamL[y] = l; streamR[y] = l + w - 1;
        for (let x = l; x <= l + w - 1; x++) kind[y * C + x] = K_WATER; // water cuts through the cliffs (gorge)
    }
    // sand banks
    for (let y = 0; y < R; y++) {
        const extraL = nGround[y * C + streamL[y]] > 0.6 ? 2 : 1;
        const extraR = nGround[y * C + streamR[y]] < 0.4 ? 2 : 1;
        for (let k = 1; k <= extraL; k++) { const i = y * C + streamL[y] - k; if (kind[i] === K_GRASS) kind[i] = K_SAND; }
        for (let k = 1; k <= extraR; k++) { const i = y * C + streamR[y] + k; if (kind[i] === K_GRASS) kind[i] = K_SAND; }
    }
    // smooth the stream: fill diagonal-only connections between rows so water is continuous
    for (let y = 1; y < R; y++) {
        const lo = Math.max(streamL[y], streamL[y - 1]), hi = Math.min(streamR[y], streamR[y - 1]);
        if (lo > hi) {
            const a = Math.min(streamR[y], streamR[y - 1]), b = Math.max(streamL[y], streamL[y - 1]);
            for (let x = a; x <= b; x++) kind[y * C + x] = K_WATER;
            if (streamL[y] > a) streamL[y] = a; if (streamR[y] < b) streamR[y] = b;
        }
    }

    // 4. bridges (2-3), each 2 rows tall
    const bridges = [];
    const bridgeRows = [clamp(cy + rng.int(-5, 4), 8, R - 10)];
    const nBridges = rng.int(2, 3);
    const upper = rng.int(Math.round(R * 0.16), Math.round(R * 0.27));
    const lower = rng.int(Math.round(R * 0.72), Math.round(R * 0.82));
    if (nBridges === 3) bridgeRows.push(upper, lower);
    else bridgeRows.push(rng.chance(0.5) ? upper : lower);
    for (const by of bridgeRows) {
        let x0 = Math.min(streamL[by], streamL[by + 1]), x1 = Math.max(streamR[by], streamR[by + 1]);
        x0 -= 1; x1 += 1; // rest on the banks
        for (let y = by; y <= by + 1; y++) for (let x = x0; x <= x1; x++) kind[y * C + x] = K_BRIDGE;
        const nearX = side > 0 ? x0 - 1 : x1 + 1;
        const farX = side > 0 ? x1 + 1 : x0 - 1;
        bridges.push({ tx0: x0, tx1: x1, ty: by, near: by * C + nearX, far: by * C + farX });
    }

    // 5. buildings
    const buildings = [];
    const nB = rng.int(9, 12);
    const plan = ['chapel'];
    const nBarn = rng.int(1, 2);
    for (let i = 0; i < nBarn; i++) plan.push('barn');
    while (plan.length < nB) plan.push('house');
    const sizes = {
        house: [[3, 3], [4, 3], [3, 4], [4, 4], [5, 3], [3, 5]],
        barn: [[6, 4], [5, 4], [4, 6], [4, 5]],
        chapel: [[4, 6], [6, 4], [4, 5], [5, 4]]
    };
    const nearWater = new Uint8Array(N); // within 3 tiles of water/sand/bridge
    for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) {
        const k = kind[y * C + x];
        if (k === K_WATER || k === K_SAND || k === K_BRIDGE) {
            for (let yy = y - 3; yy <= y + 3; yy++) for (let xx = x - 3; xx <= x + 3; xx++) if (inMap(xx, yy)) nearWater[yy * C + xx] = 1;
        }
    }
    const reserved = new Uint8Array(N); // buildings + yards + graveyard + margins
    const markRect = (arr, x0, y0, x1, y1, v) => {
        for (let y = Math.max(0, y0); y <= Math.min(R - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(C - 1, x1); x++) arr[y * C + x] = v;
    };
    const rectFree = (x0, y0, x1, y1) => {
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            if (!interior(x, y)) return false;
            const i = y * C + x;
            if (reserved[i] || nearWater[i] || kind[i] !== K_GRASS) return false;
        }
        return true;
    };
    // reserve plaza + 2-tile ring, and bridge approaches
    markRect(reserved, sq.x0 - 2, sq.y0 - 2, sq.x1 + 2, sq.y1 + 2, 1);
    for (const b of bridges) {
        const nx = b.near % C, fx = b.far % C;
        markRect(reserved, Math.min(nx, fx) - 4, b.ty - 2, Math.max(nx, fx) + 4, b.ty + 3, 1);
    }
    let graveyard = null;
    for (const bk of plan) {
        let placed = false;
        for (let tries = 0; tries < 260 && !placed; tries++) {
            const [w, h] = rng.pick(sizes[bk]);
            const minD = bk === 'house' ? 8 : bk === 'chapel' ? 12 : 15;
            const maxD = bk === 'house' ? 22 + tries / 12 : 28 + tries / 12;
            const ang = rng.float(0, Math.PI * 2);
            const d = rng.float(minD, maxD);
            const bx = Math.round(cx + Math.cos(ang) * d * 1.25 - w / 2);
            const by = Math.round(cy + Math.sin(ang) * d * 0.85 - h / 2);
            // door side: facing the square
            const bcx = bx + w / 2, bcy = by + h / 2;
            const vx = cx - bcx, vy = cy - bcy;
            let doorSide;
            if (Math.abs(vx) * 0.8 > Math.abs(vy)) doorSide = vx > 0 ? 'E' : 'W'; else doorSide = vy > 0 ? 'S' : 'N';
            if (bk === 'chapel' && w > h && (doorSide === 'E' || doorSide === 'W')) continue; // chapel door on long-axis end
            if (bk === 'chapel' && h > w && (doorSide === 'N' || doorSide === 'S')) { /* ok: door on short end */ }
            const m = 2; // yard margin
            if (!rectFree(bx - m, by - m, bx + w - 1 + m, by + h - 1 + m)) continue;
            let gy = null;
            if (bk === 'chapel') {
                // graveyard beside the chapel, perpendicular to the door axis
                const gw = rng.int(7, 9), gh = rng.int(6, 7);
                const opts = [];
                if (doorSide === 'N' || doorSide === 'S') {
                    opts.push({ x: bx - 1 - gw, y: by + Math.floor((h - gh) / 2) });
                    opts.push({ x: bx + w + 1, y: by + Math.floor((h - gh) / 2) });
                } else {
                    opts.push({ x: bx + Math.floor((w - gw) / 2), y: by - 1 - gh });
                    opts.push({ x: bx + Math.floor((w - gw) / 2), y: by + h + 1 });
                }
                rng.shuffle(opts);
                for (const o of opts) {
                    if (rectFree(o.x - 1, o.y - 1, o.x + gw, o.y + gh) &&
                        rectFree(Math.min(o.x, bx) - 1, Math.min(o.y, by) - 1, Math.max(o.x + gw, bx + w), Math.max(o.y + gh, by + h))) {
                        gy = { x: o.x, y: o.y, w: gw, h: gh }; break;
                    }
                }
                if (!gy) continue;
            }
            // place
            const id = buildings.length;
            markRect(reserved, bx - m - 1, by - m - 1, bx + w + m, by + h + m, 1);
            for (let y = by; y < by + h; y++) for (let x = bx; x < bx + w; x++) { kind[y * C + x] = K_BUILDING; bldId[y * C + x] = id; }
            for (let y = by - 1; y <= by + h; y++) for (let x = bx - 1; x <= bx + w; x++) if (kind[y * C + x] === K_GRASS) kind[y * C + x] = K_YARD;
            let dx, dy;
            if (doorSide === 'S') { dx = bx + (w >> 1); dy = by + h; }
            else if (doorSide === 'N') { dx = bx + (w >> 1); dy = by - 1; }
            else if (doorSide === 'E') { dx = bx + w; dy = by + (h >> 1); }
            else { dx = bx - 1; dy = by + (h >> 1); }
            buildings.push({ tx: bx, ty: by, tw: w, th: h, kind: bk, roof: rng.int(0, 2), doorSide, door: dy * C + dx });
            if (gy) {
                graveyard = gy;
                markRect(reserved, gy.x - 2, gy.y - 2, gy.x + gy.w + 1, gy.y + gy.h + 1, 1);
                for (let y = gy.y; y < gy.y + gy.h; y++) for (let x = gy.x; x < gy.x + gy.w; x++) kind[y * C + x] = K_GRAVEYARD;
            }
            placed = true;
        }
    }

    // fences around some house/barn yards (back + sides, distance 2 from the footprint), front left open
    const setFence = (x, y, dir) => {
        if (!inMap(x, y)) return;
        const i = y * C + x;
        if (kind[i] !== K_GRASS && kind[i] !== K_YARD) return;
        occ[i] = O_FENCE; fenceDir[i] = dir;
    };
    for (const b of buildings) {
        if (b.kind === 'chapel' || !rng.chance(b.kind === 'barn' ? 0.8 : 0.5)) continue;
        const x0 = b.tx - 2, y0 = b.ty - 2, x1 = b.tx + b.tw + 1, y1 = b.ty + b.th + 1;
        const sides = { N: () => { for (let x = x0; x <= x1; x++) setFence(x, y0, 1); },
            S: () => { for (let x = x0; x <= x1; x++) setFence(x, y1, 1); },
            W: () => { for (let y = y0 + 1; y < y1; y++) setFence(x0, y, 2); },
            E: () => { for (let y = y0 + 1; y < y1; y++) setFence(x1, y, 2); } };
        const opposite = { N: 'S', S: 'N', E: 'W', W: 'E' }[b.doorSide];
        sides[opposite]();
        // lateral sides: draw partial (keeps yards open-looking)
        for (const s of ['N', 'S', 'E', 'W']) {
            if (s === b.doorSide || s === opposite) continue;
            if (rng.chance(0.75)) sides[s]();
        }
        // corners of the door side must stay open: remove fence cells on the door-side row/col
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const onDoorSide = (b.doorSide === 'N' && y === y0) || (b.doorSide === 'S' && y === y1) ||
                (b.doorSide === 'W' && x === x0) || (b.doorSide === 'E' && x === x1);
            if (onDoorSide && occ[y * C + x] === O_FENCE) { occ[y * C + x] = O_NONE; fenceDir[y * C + x] = 0; }
        }
    }
    // graveyard: fence ring, gate facing the chapel's door side, graves inside
    const graves = [];
    let gateCell = -1;
    if (graveyard) {
        const g = graveyard, ch = buildings[0];
        const gx0 = g.x, gy0 = g.y, gx1 = g.x + g.w - 1, gy1 = g.y + g.h - 1;
        for (let x = gx0; x <= gx1; x++) { occ[gy0 * C + x] = O_FENCE; fenceDir[gy0 * C + x] = 1; occ[gy1 * C + x] = O_FENCE; fenceDir[gy1 * C + x] = 1; }
        for (let y = gy0 + 1; y < gy1; y++) { occ[y * C + gx0] = O_FENCE; fenceDir[y * C + gx0] = 2; occ[y * C + gx1] = O_FENCE; fenceDir[y * C + gx1] = 2; }
        // gate (2 wide) on the side matching the chapel's door
        const mx = gx0 + (g.w >> 1), my = gy0 + (g.h >> 1);
        let gates;
        if (ch.doorSide === 'S') gates = [gy1 * C + mx - 1, gy1 * C + mx];
        else if (ch.doorSide === 'N') gates = [gy0 * C + mx - 1, gy0 * C + mx];
        else if (ch.doorSide === 'E') gates = [(my - 1) * C + gx1, my * C + gx1];
        else gates = [(my - 1) * C + gx0, my * C + gx0];
        for (const gc of gates) { occ[gc] = O_NONE; fenceDir[gc] = 0; kind[gc] = K_PATH; }
        const gc = gates[1], gcx = gc % C, gcy = (gc / C) | 0;
        // outside cell in front of the gate
        const ox = ch.doorSide === 'E' ? 1 : ch.doorSide === 'W' ? -1 : 0, oy = ch.doorSide === 'S' ? 1 : ch.doorSide === 'N' ? -1 : 0;
        gateCell = (gcy + oy) * C + gcx + ox;
        // graves in rows (every other column, every other row), with gaps
        for (let y = gy0 + 1; y < gy1; y += 2) for (let x = gx0 + 1; x < gx1; x += 2) {
            if (!rng.chance(0.82)) continue;
            const i = y * C + x;
            if (occ[i] !== O_NONE) continue;
            occ[i] = O_GRAVE;
            graves.push({ x: tc(x) + rng.float(-5, 5), y: tc(y) + rng.float(-3, 3), kind: 'grave', scale: rng.float(0.9, 1.1), cell: i });
        }
    }

    // 6. paths
    const cost = new Float32Array(N);
    const rebuildCost = () => {
        for (let i = 0; i < N; i++) {
            const k = kind[i], o = occ[i];
            let c;
            if (o === O_FENCE || o === O_WELL || o === O_GRAVE) c = Infinity;
            else if (k === K_CLIFF || k === K_WATER || k === K_BUILDING || k === K_GRAVEYARD) c = Infinity;
            else if (k === K_PATH || k === K_PLAZA || k === K_BRIDGE) c = 0.3;
            else if (k === K_YARD) c = 2.5;
            else if (k === K_SAND) c = 5;
            else c = 1 + nPath[i] * 3.5;
            cost[i] = c;
        }
        for (const b of buildings) cost[b.door] = Math.min(cost[b.door], 1);
        for (let i = 0; i < N; i++) if (nearWater[i] && kind[i] === K_GRASS) cost[i] += 1.5;
        // keep roads off the cliff foot
        for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) {
            const i = y * C + x;
            if (cost[i] !== Infinity && kind[i] === K_GRASS && edgeDist(x, y) < cliffT[i] + 2) cost[i] += 3;
        }
    };
    const mainRoad = new Uint8Array(N);
    const roadCells = []; // main road cells in order (for torches)
    const paint = (path, wide) => {
        for (const c of path) {
            const x = c % C, y = (c / C) | 0;
            const span = wide ? 1 : 0;
            for (let yy = y; yy <= y + span; yy++) for (let xx = x; xx <= x + span; xx++) {
                if (!inMap(xx, yy)) continue;
                const i = yy * C + xx;
                const k = kind[i];
                if (occ[i] === O_FENCE || occ[i] === O_WELL || occ[i] === O_GRAVE) continue;
                if (k === K_GRASS || k === K_YARD || k === K_SAND) kind[i] = K_PATH;
                if (wide && (kind[i] === K_PATH)) mainRoad[i] = 1;
            }
            if (wide) roadCells.push(c);
        }
    };
    const route = (a, b, wide) => {
        rebuildCost();
        const p = astar(cost, a, b);
        if (p) paint(p, wide);
        return p;
    };
    // exits: first walkable cell inward from an edge
    const exitCell = (dir, along) => {
        if (dir === 'N' || dir === 'S') {
            const x = clamp(along, 6, C - 7);
            for (let k = 0; k < R; k++) { const y = dir === 'N' ? k : R - 1 - k; if (kind[y * C + x] !== K_CLIFF) return (dir === 'N' ? y : y) * C + x; }
        } else {
            const y = clamp(along, 6, R - 8);
            for (let k = 0; k < C; k++) { const x = dir === 'W' ? k : C - 1 - k; if (kind[y * C + x] !== K_CLIFF) return y * C + x; }
        }
        return -1;
    };
    const nearDir = side > 0 ? 'W' : 'E', farDir = side > 0 ? 'E' : 'W';
    const mainB = bridges[0];
    // near lateral road
    route(spawnCell, exitCell(nearDir, cy + rng.int(-10, 10)), true);
    // far lateral road via main bridge
    route(spawnCell, mainB.near, true);
    route(mainB.far, exitCell(farDir, cy + rng.int(-12, 12)), true);
    // N / S roads on the near side (at least one)
    const ns = rng.chance(0.5) ? ['N', 'S'] : [rng.pick(['N', 'S'])];
    for (const d of ns) route(spawnCell, exitCell(d, cx - side * rng.int(0, 12)), true);
    // extra bridges: square -> near end, far end -> far-side N/S exit
    for (let bi = 1; bi < bridges.length; bi++) {
        const b = bridges[bi];
        route(spawnCell, b.near, true);
        const up = b.ty < R / 2;
        const fx = (side > 0 ? streamR[b.ty] : streamL[b.ty]) + side * rng.int(7, 16);
        route(b.far, exitCell(up ? 'N' : 'S', fx), true);
    }
    // building spurs (closest first)
    const order = buildings.map((b, i) => i).sort((a, b) => {
        const A = buildings[a], B = buildings[b];
        return Math.hypot(A.tx - cx, A.ty - cy) - Math.hypot(B.tx - cx, B.ty - cy);
    });
    for (const i of order) route(buildings[i].door, spawnCell, false);
    if (gateCell >= 0) route(gateCell, spawnCell, false);

    // 7. torches
    const torches = [];
    const torchOk = (i) => {
        if (i < 0 || i >= N) return false;
        const k = kind[i];
        return (k === K_GRASS || k === K_YARD || k === K_PLAZA) && occ[i] === O_NONE;
    };
    const farFromTorches = (x, y, minTiles) => {
        for (const t of torches) if (Math.hypot(t.tx - x, t.ty - y) < minTiles) return false;
        return true;
    };
    const addTorch = (i, minTiles = 6) => {
        const x = i % C, y = (i / C) | 0;
        if (!torchOk(i) || !farFromTorches(x, y, minTiles)) return false;
        if (Math.abs(x - cx) <= 1 && Math.abs(y - (cy + 1)) <= 2) return false; // spawn clearance
        occ[i] = O_TORCH;
        torches.push({ tx: x, ty: y, cell: i });
        return true;
    };
    // plaza corners
    addTorch((sq.y0 + 1) * C + sq.x0 + 1, 3); addTorch((sq.y0 + 1) * C + sq.x1 - 1, 3);
    addTorch((sq.y1 - 1) * C + sq.x0 + 1, 3); addTorch((sq.y1 - 1) * C + sq.x1 - 1, 3);
    // bridge ends (just beside the road on the banks)
    for (const b of bridges) {
        for (const c of [b.near, b.far]) {
            const x = c % C, y = (c / C) | 0;
            const dx = c === b.near ? -side : side;
            for (const cand of [(y - 1) * C + x + dx, (y + 2) * C + x + dx, (y - 1) * C + x, (y + 2) * C + x]) if (addTorch(cand, 4)) break;
        }
    }
    // doors
    for (const b of buildings) {
        if (b.kind !== 'chapel' && !rng.chance(0.7)) continue;
        const x = b.door % C, y = (b.door / C) | 0;
        const lat = (b.doorSide === 'N' || b.doorSide === 'S') ? [[-1, 0], [1, 0], [-2, 0], [2, 0]] : [[0, -1], [0, 1], [0, -2], [0, 2]];
        for (const [ox, oy] of lat) if (addTorch((y + oy) * C + x + ox, 4)) break;
    }
    if (gateCell >= 0) { const x = gateCell % C, y = (gateCell / C) | 0; for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0]]) if (addTorch((y + oy) * C + x + ox, 4)) break; }
    // along main roads
    for (let k = 0; k < roadCells.length && torches.length < 24; k += 3) {
        const c = roadCells[k], x = c % C, y = (c / C) | 0;
        if (!interior(x, y, 2)) continue;
        const cands = [[-1, 0], [2, 0], [0, -1], [0, 2]];
        const [ox, oy] = cands[(k / 3 + seed) % 4 | 0];
        addTorch((y + oy) * C + x + ox, 9);
    }
    while (torches.length > 24) { const t = torches.pop(); occ[t.cell] = O_NONE; }

    // proximity masks
    const dilate = (pred, r) => {
        const src = new Uint8Array(N); for (let i = 0; i < N; i++) if (pred(i)) src[i] = 1;
        const tmp = new Uint8Array(N), out = new Uint8Array(N);
        for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) {
            let v = 0; for (let xx = Math.max(0, x - r); xx <= Math.min(C - 1, x + r) && !v; xx++) v = src[y * C + xx];
            tmp[y * C + x] = v;
        }
        for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) {
            let v = 0; for (let yy = Math.max(0, y - r); yy <= Math.min(R - 1, y + r) && !v; yy++) v = tmp[yy * C + x];
            out[y * C + x] = v;
        }
        return out;
    };
    const isWay = (i) => kind[i] === K_PATH || kind[i] === K_PLAZA || kind[i] === K_BRIDGE;
    const nearPath1 = dilate(isWay, 1);
    const nearPath2 = dilate(isWay, 2);
    const nearBld = dilate((i) => kind[i] === K_BUILDING || kind[i] === K_GRAVEYARD, 2);
    const nearBld6 = dilate((i) => kind[i] === K_BUILDING, 6);
    const nearWet = dilate((i) => kind[i] === K_WATER || kind[i] === K_SAND, 1);
    const nearCliff = dilate((i) => kind[i] === K_CLIFF, 2);

    // 8. ground tiles
    const ground = new Int16Array(N);
    for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) {
        const i = y * C + x, k = kind[i], r = rng.next();
        let t;
        switch (k) {
            case K_CLIFF: t = r < 0.06 ? TILE.CLIFF1 : TILE.CLIFF0; break; // snowy variant used sparingly
            case K_WATER: case K_BRIDGE:
                t = ((x + y) & 1) ? TILE.WATER0 : TILE.WATER1;
                if (k === K_BRIDGE && (x < streamL[y] || x > streamR[y])) t = TILE.SAND0;
                break;
            case K_SAND: t = TILE.SAND0; break;
            case K_PLAZA: {
                const edge = x === sq.x0 || x === sq.x1 || y === sq.y0 || y === sq.y1;
                t = edge ? TILE.STONE1 : (r < 0.55 ? TILE.STONE0 : TILE.STONE1);
                break;
            }
            case K_PATH: t = r < 0.5 ? TILE.DIRT0 : r < 0.85 ? TILE.DIRT1 : TILE.DIRT2; break;
            case K_BUILDING: t = TILE.DIRT2; break;
            case K_GRAVEYARD: t = r < 0.5 || occ[i] === O_FENCE ? TILE.GRASS_DARK0 : r < 0.85 ? TILE.GRASS_DARK1 : TILE.MUD0; break;
            case K_YARD: {
                t = nFlower[i] > 0.55 && r < 0.6 ? (r < 0.3 ? TILE.FLOWERS0 : TILE.FLOWERS1) : (r < 0.5 ? TILE.GRASS0 : TILE.GRASS2);
                break;
            }
            default: {
                const g = nGround[i];
                const forest = edgeDist(x, y) < 14 || nForest[i] > 0.68;
                if (nFlower[i] > 0.74 && !forest && r < 0.55) t = r < 0.3 ? TILE.FLOWERS0 : TILE.FLOWERS1;
                else t = g < 0.25 ? (r < 0.6 ? TILE.GRASS3 : TILE.GRASS1) : g < 0.45 ? (r < 0.5 ? TILE.GRASS0 : TILE.GRASS1) : (r < 0.5 ? TILE.GRASS2 : TILE.GRASS0);
            }
        }
        ground[i] = t;
    }
    // barns get muddy aprons
    for (const b of buildings) {
        if (b.kind !== 'barn') continue;
        const x = b.door % C, y = (b.door / C) | 0;
        for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 2; xx <= x + 2; xx++) {
            const i = yy * C + xx;
            if (inMap(xx, yy) && (kind[i] === K_YARD || kind[i] === K_PATH) && rng.chance(0.9)) ground[i] = TILE.MUD0;
        }
    }

    // 9. trees
    const trees = [];
    const sqDist = (x, y) => {
        const dx = Math.max(sq.x0 - x, 0, x - sq.x1), dy = Math.max(sq.y0 - y, 0, y - sq.y1);
        return Math.hypot(dx, dy);
    };
    const free8 = (x, y, pred) => {
        for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) {
            if (!inMap(xx, yy)) return false;
            if (!pred(yy * C + xx)) return false;
        }
        return true;
    };
    const noTreeAround = (i) => occ[i] !== O_TREE && occ[i] !== O_BOULDER;
    const cells = [];
    for (let i = 0; i < N; i++) cells.push(i);
    rng.shuffle(cells);
    for (const i of cells) {
        if (kind[i] !== K_GRASS || occ[i] !== O_NONE || nearPath1[i] || nearBld[i]) continue;
        const x = i % C, y = (i / C) | 0;
        const sd = sqDist(x, y);
        if (sd < 6) continue;
        const ed = edgeDist(x, y) - cliffT[i];
        const e = 1 - clamp(ed / 20, 0, 1);
        const f = nForest[i];
        let dens = 0.05 + 0.55 * Math.pow(e, 1.4) + (f > 0.6 ? (f - 0.6) * 1.6 : 0);
        if (f < 0.32) dens *= 0.08; // clearings
        if (nearPath2[i]) dens *= 0.5;
        if (nearWet[i]) dens *= 0.3;
        dens *= clamp((sd - 6) / 10, 0.15, 1); // village thinning
        if (rng.next() >= dens) continue;
        if (!free8(x, y, noTreeAround)) continue;
        const villagey = sd < 20 || nearBld6[i];
        const oak = villagey ? rng.chance(0.75) : rng.chance(0.07);
        occ[i] = O_TREE;
        trees.push({ x: tc(x) + rng.float(-9, 9), y: tc(y) + rng.float(-9, 9), kind: oak ? 'oak' : 'pine',
            scale: oak ? rng.float(0.8, 1.1) : rng.float(0.78, 1.18), cell: i });
    }
    // a few oaks scattered inside the village (gardens), not in the yard ring
    for (let k = 0; k < 40; k++) {
        const b = rng.pick(buildings); if (!b) break;
        const x = b.tx + rng.int(-4, b.tw + 3), y = b.ty + rng.int(-4, b.th + 3);
        if (!inMap(x, y)) continue;
        const i = y * C + x;
        if (kind[i] !== K_GRASS || occ[i] !== O_NONE || nearPath1[i] || nearBld[i] || sqDist(x, y) < 4) continue;
        if (!free8(x, y, (j) => noTreeAround(j) && occ[j] !== O_FENCE)) continue;
        occ[i] = O_TREE;
        trees.push({ x: tc(x) + rng.float(-8, 8), y: tc(y) + rng.float(-8, 8), kind: 'oak', scale: rng.float(0.75, 1.0), cell: i });
    }

    // forest floor: darker grass where trees stand close together (dithered edges)
    {
        // round (distance-weighted) canopy density instead of a box count -> organic, non-rectangular patches
        const dens = new Float32Array(N);
        for (const t of trees) {
            const fx = t.x / T - 0.5, fy = t.y / T - 0.5, x = t.cell % C, y = (t.cell / C) | 0;
            for (let yy = y - 3; yy <= y + 3; yy++) for (let xx = x - 3; xx <= x + 3; xx++) {
                if (!inMap(xx, yy)) continue;
                const d = Math.hypot(xx - fx, yy - fy);
                if (d < 3.3) dens[yy * C + xx] += 1 - d / 3.3;
            }
        }
        for (let i = 0; i < N; i++) {
            if (kind[i] !== K_GRASS) continue;
            const v = dens[i] + nGround[i] * 1.1 + rng.float(-0.15, 0.15);
            if (v > DARK_T) ground[i] = rng.chance(0.5) ? TILE.GRASS_DARK0 : TILE.GRASS_DARK1;
        }
    }

    // 10. boulders & rocks
    const rocks = [];
    const openAround = (i) => {
        const k = kind[i];
        return (k === K_GRASS || k === K_SAND || k === K_YARD) && occ[i] === O_NONE;
    };
    for (const i of cells) {
        const k = kind[i];
        if ((k !== K_GRASS && k !== K_SAND) || occ[i] !== O_NONE || nearPath1[i] || nearBld[i]) continue;
        const x = i % C, y = (i / C) | 0;
        if (sqDist(x, y) < 5) continue;
        const r = rng.next();
        const pB = nearCliff[i] ? 0.03 : k === K_SAND ? 0.02 : 0.003;
        const pR = nearCliff[i] ? 0.04 : k === K_SAND ? 0.05 : 0.008;
        if (r < pB) {
            if (!free8(x, y, openAround)) continue;
            occ[i] = O_BOULDER;
            rocks.push({ x: tc(x) + rng.float(-4, 4), y: tc(y) + rng.float(-4, 4), kind: 'boulder', scale: rng.float(0.6, 0.85), cell: i });
        } else if (r < pB + pR) {
            if (!free8(x, y, (j) => openAround(j) || isWay(j))) continue;
            occ[i] = O_ROCK;
            rocks.push({ x: tc(x) + rng.float(-10, 10), y: tc(y) + rng.float(-10, 10), kind: 'rock', scale: rng.float(0.7, 1.15), cell: i });
        }
    }

    // 11. shrubs (no collision)
    const shrubs = [];
    for (const i of cells) {
        const k = kind[i];
        if ((k !== K_GRASS && k !== K_YARD) || occ[i] !== O_NONE) continue;
        const x = i % C, y = (i / C) | 0;
        if (sqDist(x, y) < 2) continue;
        if (Math.abs(x - cx) <= 2 && Math.abs(y - (cy + 1)) <= 2) continue;
        if (isWay(i)) continue;
        let p = 0.025;
        if (k === K_YARD) p = 0.12;
        if (nForest[i] > 0.5 && nForest[i] < 0.7) p += 0.06; // forest margins
        if (nearPath1[i]) p *= 0.5;
        if (rng.next() >= p) continue;
        occ[i] = O_SHRUB;
        shrubs.push({ x: tc(x) + rng.float(-14, 14), y: tc(y) + rng.float(-14, 14), scale: rng.float(0.6, 1.05), cell: i });
    }

    // 12. blocked + connectivity
    const blocked = new Uint8Array(N);
    const computeBlocked = () => {
        for (let i = 0; i < N; i++) {
            const k = kind[i], o = occ[i];
            blocked[i] = (k === K_CLIFF || k === K_WATER || k === K_BUILDING ||
                o === O_TREE || o === O_BOULDER || o === O_FENCE || o === O_GRAVE || o === O_WELL) ? 1 : 0;
        }
    };
    const removable = (i) => { const o = occ[i]; return o === O_TREE || o === O_BOULDER || o === O_FENCE || o === O_GRAVE; };
    const reach = new Uint8Array(N);
    const queue = new Int32Array(N);
    const flood = () => {
        reach.fill(0);
        let h = 0, t = 0;
        queue[t++] = spawnCell; reach[spawnCell] = 1;
        while (h < t) {
            const c = queue[h++], x = c % C, y = (c / C) | 0;
            for (let d = 0; d < 4; d++) {
                const nx = x + DX[d], ny = y + DY[d];
                if (!inMap(nx, ny)) continue;
                const n = ny * C + nx;
                if (reach[n] || blocked[n]) continue;
                reach[n] = 1; queue[t++] = n;
            }
        }
    };
    const removed = new Uint8Array(N);
    const prev = new Int32Array(N);
    const seen = new Uint8Array(N);
    computeBlocked();
    occ[spawnCell] = O_NONE;
    for (let pass = 0; pass < 60; pass++) {
        flood();
        let orphan = -1;
        for (let i = 0; i < N; i++) if (!blocked[i] && !reach[i]) { orphan = i; break; }
        if (orphan < 0) break;
        // BFS from the orphan through free or removable cells until a reached cell
        seen.fill(0);
        let h = 0, t = 0;
        queue[t++] = orphan; seen[orphan] = 1; prev[orphan] = -1;
        let hit = -1;
        while (h < t && hit < 0) {
            const c = queue[h++], x = c % C, y = (c / C) | 0;
            for (let d = 0; d < 4; d++) {
                const nx = x + DX[d], ny = y + DY[d];
                if (!inMap(nx, ny)) continue;
                const n = ny * C + nx;
                if (seen[n]) continue;
                if (blocked[n] && !removable(n)) continue;
                seen[n] = 1; prev[n] = c; queue[t++] = n;
                if (reach[n]) { hit = n; break; }
            }
        }
        if (hit >= 0) {
            for (let c = hit; c !== -1; c = prev[c]) if (blocked[c] && removable(c)) { removed[c] = 1; occ[c] = O_NONE; fenceDir[c] = 0; blocked[c] = 0; }
        } else {
            // enclosed by permanent blockers: fill the pocket
            for (let k = 0; k < t; k++) { const c = queue[k]; if (!blocked[c]) blocked[c] = 1; }
        }
    }
    flood();
    // drop removed / unreachable decorations
    const keep = (o) => !removed[o.cell] && (blocked[o.cell] ? occ[o.cell] !== O_NONE : reach[o.cell]);
    const treesF = trees.filter((o) => !removed[o.cell] && occ[o.cell] === O_TREE);
    const rocksF = rocks.filter((o) => occ[o.cell] === O_BOULDER || occ[o.cell] === O_ROCK).filter(keep);
    const gravesF = graves.filter((o) => occ[o.cell] === O_GRAVE);
    const torchesF = torches.filter((t) => reach[t.cell] && occ[t.cell] === O_TORCH);

    // 13. crates
    const crates = [];
    const crateOk = (i) => {
        if (!reach[i] || blocked[i] || occ[i] !== O_NONE || kind[i] === K_BRIDGE) return false;
        const x = i % C, y = (i / C) | 0;
        if (Math.abs(x - cx) <= 3 && Math.abs(y - (cy + 1)) <= 3) return false;
        if (!interior(x, y, 1)) return false;
        for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) {
            const j = yy * C + xx;
            if (blocked[j] || kind[j] === K_WATER || occ[j] === O_TORCH) return false;
        }
        for (const c of crates) if (Math.abs(c.tx - x) + Math.abs(c.ty - y) < 4) return false;
        return true;
    };
    const buckets = { bld: [], path: [], forest: [], plaza: [], any: [] };
    const nearTree3 = dilate((i) => occ[i] === O_TREE, 3);
    for (const i of cells) {
        const k = kind[i];
        if (k === K_YARD) buckets.bld.push(i);
        else if (k === K_PLAZA) buckets.plaza.push(i);
        else if (k === K_GRASS && nearPath1[i]) buckets.path.push(i);
        else if (k === K_GRASS && nearTree3[i]) buckets.forest.push(i);
        else if (k === K_GRASS || k === K_SAND) buckets.any.push(i);
    }
    const take = (list, n) => {
        let got = 0;
        for (const i of list) {
            if (got >= n || crates.length >= CRATE.count) break;
            if (!crateOk(i)) continue;
            const x = i % C, y = (i / C) | 0;
            crates.push({ x: tc(x) + rng.float(-6, 6), y: tc(y) + rng.float(-6, 6), flashlight: false, tx: x, ty: y });
            got++;
        }
    };
    take(buckets.plaza, 2); take(buckets.bld, 14); take(buckets.path, 14); take(buckets.forest, 13);
    take(buckets.any, CRATE.count); take(buckets.path, CRATE.count); take(buckets.forest, CRATE.count); take(buckets.bld, CRATE.count);
    const spx = tc(cx), spy = tc(cy + 1);
    const far = crates.filter((c) => Math.hypot(c.x - spx, c.y - spy) >= 900);
    const farther = far.filter((c) => Math.hypot(c.x - spx, c.y - spy) >= 1200);
    const fl = farther.length ? rng.pick(farther) : far.length ? rng.pick(far) : null;
    if (fl) fl.flashlight = true;

    // 14. fences -> segments
    const fences = [];
    const used = new Uint8Array(N);
    for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) {
        const i = y * C + x;
        if (occ[i] !== O_FENCE || used[i]) continue;
        const hor = fenceDir[i] === 1;
        let len = 0;
        if (hor) { while (x + len < C && occ[i + len] === O_FENCE && fenceDir[i + len] === 1 && !used[i + len]) { used[i + len] = 1; len++; } }
        else { while (y + len < R && occ[i + len * C] === O_FENCE && fenceDir[i + len * C] === 2 && !used[i + len * C]) { used[i + len * C] = 1; len++; } }
        fences.push({ x: tc(x), y: tc(y), horizontal: hor, length: len });
    }

    // water grid (bridges are dry)
    const water = new Uint8Array(N);
    for (let i = 0; i < N; i++) water[i] = kind[i] === K_WATER ? 1 : 0;

    // pixel-space outputs
    const strip = (o) => { const { cell, ...rest } = o; void cell; return rest; };
    return {
        seed, cols: C, rows: R, tileSize: T,
        ground, water, blocked,
        buildings: buildings.map((b) => ({
            x: b.tx * T, y: b.ty * T, w: b.tw * T, h: b.th * T, kind: b.kind, roof: b.roof,
            door: { x: tc(b.door % C), y: tc((b.door / C) | 0), side: b.doorSide }
        })),
        trees: treesF.map(strip),
        shrubs: shrubs.filter((s) => occ[s.cell] === O_SHRUB && reach[s.cell]).map(strip),
        rocks: [...rocksF.map(strip), ...gravesF.map(strip)],
        bridges: bridges.map((b) => ({ x: b.tx0 * T, y: b.ty * T, w: (b.tx1 - b.tx0 + 1) * T, h: 2 * T, vertical: false })),
        torches: torchesF.map((t) => ({ x: tc(t.tx), y: tc(t.ty) })),
        crates: crates.map((c) => ({ x: c.x, y: c.y, flashlight: c.flashlight })),
        fences,
        playerSpawn: { x: spx, y: spy },
        // extras (not in PLAN contract, additive)
        square: { x: sq.x0 * T, y: sq.y0 * T, w: (sq.x1 - sq.x0 + 1) * T, h: (sq.y1 - sq.y0 + 1) * T },
        well: { x: tc(cx), y: tc(cy - 2) },
        graveyard: graveyard ? { x: graveyard.x * T, y: graveyard.y * T, w: graveyard.w * T, h: graveyard.h * T } : null,
        reachable: reach // Uint8Array: 1 = walkable and connected to spawn
    };
}
// Extras on MapData: square, well {x,y}, graveyard rect|null, buildings[].door {x,y,side:'N'|'S'|'E'|'W'},
// rocks[] also holds headstones (kind:'grave'), fences[] {x,y (centre of first tile), horizontal, length (tiles)},
// bridges[] vertical:false = stream runs N-S and the bridge is crossed horizontally (W<->E).

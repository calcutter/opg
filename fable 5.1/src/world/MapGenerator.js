// ---------------------------------------------------------------------------
// MapGenerator - pure data, no Phaser. Generates a deterministic mountain
// village map (tiles + props + buildings + torches + crate spots) from a seed.
// Runs under plain node (see tools/test_map.mjs).
// ---------------------------------------------------------------------------
import { TILE, MAP_W, MAP_H, T, TORCHES, CRATES, TEX, SOLID_TILES } from '../config.js';

export const PLAYER_R = 18;          // used to inflate obstacles for the walkability check
const SPACING = 44;                  // free gap kept between solid props (player diameter + margin)

// Zone of a cell (what already occupies it). Used for placement rules only.
export const Z = { OPEN: 0, CLIFF: 1, WATER: 2, SAND: 3, PLAZA: 4, PATH: 5, FOOT: 6, YARD: 7, BRIDGE: 8, GRAVE: 9 };

// ---------------------------------------------------------------------------
// PRNG + noise
// ---------------------------------------------------------------------------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix, iy, s) {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iy | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9E3779B1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const smooth = (t) => t * t * (3 - 2 * t);
function vnoise(x, y, s) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = smooth(x - x0), fy = smooth(y - y0);
  const a = hash2(x0, y0, s), b = hash2(x0 + 1, y0, s), c = hash2(x0, y0 + 1, s), d = hash2(x0 + 1, y0 + 1, s);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}
export function fbm(x, y, s, oct = 3) {
  let v = 0, amp = 0.5, f = 1, sum = 0;
  for (let i = 0; i < oct; i++) { v += amp * vnoise(x * f, y * f, s + i * 101); sum += amp; amp *= 0.5; f *= 2; }
  return v / sum;
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const GRASS_LIKE = new Set([T.GRASS_A, T.GRASS_B, T.GRASS_C, T.GRASS_FLOWERS, T.GRASS_DARK, T.NEEDLES, T.DIRT_A, T.DIRT_B, T.MUD]);
const TREE_GROUND = new Set([...GRASS_LIKE, T.ROCKY, T.SNOW_A, T.SNOW_B]);

// ---------------------------------------------------------------------------
export function generateMap(seed = 1) {
  seed = (Number(seed) >>> 0) || 1;
  const rng = mulberry32(seed);
  const W = MAP_W, H = MAP_H, N = W * H;
  const ground = new Uint8Array(N);
  const solid = new Uint8Array(N);
  const zone = new Uint8Array(N);
  const forest = new Float32Array(N);
  const edgeDist = new Float32Array(N); // distance to cliff threshold (negative inside cliff)
  const idx = (x, y) => y * W + x;
  const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const ns = Math.floor(rng() * 1e6);
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];

  const spawnTile = { x: 52, y: 33 };
  const spawn = { x: spawnTile.x * TILE + TILE / 2, y: spawnTile.y * TILE + TILE / 2 };
  const PCX = spawnTile.x + 0.5, PCY = spawnTile.y + 0.5;   // plaza centre in tile units
  const PLAZA_R = 5.4;

  // ---- 1. base ground -----------------------------------------------------
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = idx(x, y);
    const n = fbm(x * 0.08, y * 0.08, ns + 1);
    const f = fbm(x * 0.05, y * 0.05, ns + 2);
    forest[i] = f;
    let t = n < 0.42 ? T.GRASS_B : n < 0.6 ? T.GRASS_A : T.GRASS_C;
    if (n > 0.5 && rng() < 0.04) t = T.GRASS_FLOWERS;
    const d = fbm(x * 0.12, y * 0.12, ns + 3);
    if (d > 0.76) t = d > 0.83 ? T.MUD : (rng() < 0.5 ? T.DIRT_A : T.DIRT_B);
    if (f > 0.6) t = f > 0.7 ? T.NEEDLES : T.GRASS_DARK;
    ground[i] = t;
  }

  // ---- 2. river (vertical, wobbly), on a random side -----------------------
  const rs = rng() < 0.5 ? -1 : 1;              // river side relative to plaza
  const RX = PCX + rs * 18;
  const ph = rng() * Math.PI * 2;
  const rcx = new Float32Array(H), rhw = new Float32Array(H);
  for (let y = 0; y < H; y++) {
    rcx[y] = RX + 4.5 * Math.sin(y * 0.09 + ph) + 8 * (fbm(y * 0.06, 7.3, ns + 4) - 0.5);
    rhw[y] = 1.05 + 0.6 * fbm(y * 0.15, 3.1, ns + 5);
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = Math.abs(x + 0.5 - rcx[y]);
    const i = idx(x, y);
    if (d <= rhw[y]) { ground[i] = T.WATER_A; solid[i] = 1; zone[i] = Z.WATER; }
    else if (d <= rhw[y] + 1.3) { ground[i] = T.SAND; zone[i] = Z.SAND; }
  }

  // ---- 3. cliff ring with noisy inner edge --------------------------------
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = idx(x, y);
    const de = Math.min(x, y, W - 1 - x, H - 1 - y);
    const th = 3.6 + 2.6 * fbm(x * 0.16, y * 0.16, ns + 6);
    edgeDist[i] = de - th;
    if (de < th) { ground[i] = T.CLIFF; solid[i] = 1; zone[i] = Z.CLIFF; }
  }
  // snow / rocky ground near the cliffs
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = idx(x, y);
    if (zone[i] !== Z.OPEN) continue;
    const ed = edgeDist[i];
    if (ed > 3.2) continue;
    const sn = fbm(x * 0.2, y * 0.2, ns + 7);
    if (sn > 0.56 - (3.2 - ed) * 0.06) ground[i] = rng() < 0.6 ? T.SNOW_A : T.SNOW_B;
    else if (ed < 1.6 && rng() < 0.55) ground[i] = T.ROCKY;
  }
  // water typing: edge cells WATER_A, enclosed cells WATER_DEEP
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = idx(x, y);
    if (zone[i] !== Z.WATER) continue;
    const isW = (xx, yy) => inb(xx, yy) && zone[idx(xx, yy)] === Z.WATER;
    ground[i] = isW(x - 1, y) && isW(x + 1, y) && isW(x, y - 1) && isW(x, y + 1) ? T.WATER_DEEP : T.WATER_A;
  }

  // ---- 4. plaza ------------------------------------------------------------
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = Math.hypot(x + 0.5 - PCX, y + 0.5 - PCY);
    if (d <= PLAZA_R) {
      const i = idx(x, y);
      ground[i] = d > PLAZA_R - 0.9 ? T.PATH_A : (rng() < 0.85 ? T.GRAVEL : T.PATH_B);
      zone[i] = Z.PLAZA;
    }
  }

  // ---- 5. paths + bridges ---------------------------------------------------
  const polylines = [];   // [{pts:[{x,y}], bridge:boolean}] final rasterised segments (tile units)
  const bridges = [];     // {x0,x1,y0,y1 (tiles, inclusive), horizontal}
  const jit = (a) => (rng() * 2 - 1) * a;

  function stampSegment(p0, p1, radius, bridge, tileFn) {
    const minx = Math.max(0, Math.floor(Math.min(p0.x, p1.x) - radius - 1));
    const maxx = Math.min(W - 1, Math.ceil(Math.max(p0.x, p1.x) + radius + 1));
    const miny = Math.max(0, Math.floor(Math.min(p0.y, p1.y) - radius - 1));
    const maxy = Math.min(H - 1, Math.ceil(Math.max(p0.y, p1.y) + radius + 1));
    const dx = p1.x - p0.x, dy = p1.y - p0.y, len2 = dx * dx + dy * dy || 1;
    const horizontal = Math.abs(dx) >= Math.abs(dy);
    const br = bridge ? { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, horizontal, cells: 0 } : null;
    for (let y = miny; y <= maxy; y++) for (let x = minx; x <= maxx; x++) {
      const cx = x + 0.5, cy = y + 0.5;
      const t = clamp(((cx - p0.x) * dx + (cy - p0.y) * dy) / len2, 0, 1);
      const qx = p0.x + dx * t, qy = p0.y + dy * t;
      if (Math.hypot(cx - qx, cy - qy) > radius) continue;
      const i = idx(x, y);
      const z = zone[i];
      if (z === Z.CLIFF || z === Z.FOOT || z === Z.PLAZA || z === Z.BRIDGE || z === Z.GRAVE) continue;
      if (z === Z.WATER) {
        if (!bridge) continue;
        ground[i] = horizontal ? T.BRIDGE_H : T.BRIDGE_V; solid[i] = 0; zone[i] = Z.BRIDGE;
        br.x0 = Math.min(br.x0, x); br.x1 = Math.max(br.x1, x); br.y0 = Math.min(br.y0, y); br.y1 = Math.max(br.y1, y); br.cells++;
        continue;
      }
      ground[i] = tileFn ? tileFn(i) : (rng() < 0.65 ? T.PATH_A : T.PATH_B);
      zone[i] = Z.PATH;
    }
    if (br && br.cells) bridges.push(br);
  }

  function stampPath(points, radius = 1.0) {
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      const bridge = !!a.bridge;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      let pts = [a, b];
      if (!bridge && len > 6) {
        const n = Math.ceil(len / 5);
        const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
        pts = [a];
        for (let k = 1; k < n; k++) {
          const t = k / n, j = jit(1.3);
          pts.push({ x: a.x + (b.x - a.x) * t + nx * j, y: a.y + (b.y - a.y) * t + ny * j });
        }
        pts.push(b);
      }
      for (let k = 0; k < pts.length - 1; k++) stampSegment(pts[k], pts[k + 1], radius, bridge);
      polylines.push({ pts, bridge });
    }
  }

  const rx = (y) => rcx[clamp(Math.round(y), 0, H - 1)];
  const BW = 6.5; // bridge approach half-length (tiles from the river centre)
  // to the river and across (main bridge at plaza height)
  const yB1 = 34;
  stampPath([
    { x: PCX + rs * 4.5, y: yB1 }, { x: rx(yB1) - rs * BW, y: yB1, bridge: true }, { x: rx(yB1) + rs * BW, y: yB1 },
    { x: PCX + rs * 42, y: yB1 + jit(4) },
  ]);
  // away from the river to the far edge
  stampPath([
    { x: PCX - rs * 4.5, y: 33 }, { x: PCX - rs * 22, y: 33 + jit(7) }, { x: PCX - rs * 46, y: 31 + jit(6) },
  ]);
  // north
  const nxj = 53 + Math.round(jit(3));
  stampPath([{ x: 53, y: PCY - 4.5 }, { x: nxj, y: 17 }, { x: nxj + jit(3), y: 1 }]);
  // north-west branch over a second bridge
  const yB2 = 13 + Math.round(jit(2));
  stampPath([
    { x: nxj, y: 17 }, { x: rx(yB2) - rs * BW, y: yB2, bridge: true }, { x: rx(yB2) + rs * BW, y: yB2 },
    { x: rx(yB2) + rs * 14, y: yB2 - 4 + jit(2) },
  ]);
  // south, then over a third bridge
  const yB3 = 54 + Math.round(jit(2));
  stampPath([
    { x: 52, y: PCY + 4.5 }, { x: 52 - rs * 5 + jit(2), y: 46 }, { x: rx(yB3) - rs * BW, y: yB3, bridge: true }, { x: rx(yB3) + rs * BW, y: yB3 },
    { x: rx(yB3) + rs * 14, y: yB3 + 5 + jit(2) },
  ]);
  // a short lane south-east/south-west on the far side
  stampPath([{ x: PCX - rs * 4, y: PCY + 3.5 }, { x: PCX - rs * 16, y: 50 + jit(3) }, { x: PCX - rs * 28, y: 58 + jit(2) }]);

  // ---- helpers: spatial hash for props, placement checks -------------------
  const props = [];
  const hash = new Map();
  const HC = 96;
  const hkey = (x, y) => Math.floor(x / HC) * 4096 + Math.floor(y / HC);
  function hashAdd(e) { const k = hkey(e.x, e.y); let a = hash.get(k); if (!a) hash.set(k, a = []); a.push(e); }
  function hashNear(x, y, r, fn) {
    const c0 = Math.floor((x - r) / HC), c1 = Math.floor((x + r) / HC), r0 = Math.floor((y - r) / HC), r1 = Math.floor((y + r) / HC);
    for (let cx = c0; cx <= c1; cx++) for (let cy = r0; cy <= r1; cy++) {
      const a = hash.get(cx * 4096 + cy); if (!a) continue;
      for (const e of a) if (fn(e) === true) return true;
    }
    return false;
  }
  const blockR = (e) => (e.body ? Math.max(e.body.w, e.body.h) / 2 : e.radius);
  // can a solid prop of radius r sit here (keeps a player-sized gap to other solids/torches)?
  function canPlaceSolid(x, y, r) {
    return !hashNear(x, y, r + 140, (e) => (e.dead ? false : Math.hypot(e.x - x, e.y - y) < r + blockR(e) + SPACING));
  }
  function anyWithin(x, y, d) { return hashNear(x, y, d, (e) => (!e.dead && Math.hypot(e.x - x, e.y - y) < d)); }
  function addProp(p) { props.push(p); if (p.solid) hashAdd(p); return p; }
  const cellOf = (px, py) => ({ x: Math.floor(px / TILE), y: Math.floor(py / TILE) });
  const zoneAt = (px, py) => { const c = cellOf(px, py); return inb(c.x, c.y) ? zone[idx(c.x, c.y)] : Z.CLIFF; };
  const groundAt = (px, py) => { const c = cellOf(px, py); return inb(c.x, c.y) ? ground[idx(c.x, c.y)] : T.CLIFF; };
  const distSpawn = (px, py) => Math.hypot(px - spawn.x, py - spawn.y);

  // ---- 6. buildings ---------------------------------------------------------
  const buildings = [];
  const pathSamples = []; // {x,y,nx,ny} tile units, along paths, for side placements
  for (const pl of polylines) {
    if (pl.bridge) continue;
    for (let k = 0; k < pl.pts.length - 1; k++) {
      const a = pl.pts[k], b = pl.pts[k + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y); if (len < 1) continue;
      const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
      for (let t = 0.1; t < 0.95; t += 2 / len) pathSamples.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, nx, ny });
    }
  }

  function footRect(px, py, fw, fh) {
    return {
      x0: Math.floor((px - fw / 2) / TILE), x1: Math.floor((px + fw / 2 - 1) / TILE),
      y0: Math.floor((py - fh / 2) / TILE), y1: Math.floor((py + fh / 2 - 1) / TILE),
    };
  }
  function tryBuilding(key, px, py) {
    const tex = TEX[key];
    const fw = tex.w - 8, fh = tex.h - 8;
    const r = footRect(px, py, fw, fh);
    if (r.x0 < 7 || r.y0 < 7 || r.x1 > W - 8 || r.y1 > H - 8) return null;
    for (let y = r.y0 - 2; y <= r.y1 + 2; y++) for (let x = r.x0 - 2; x <= r.x1 + 2; x++) {
      const z = zone[idx(x, y)];
      const inside = x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
      if (z === Z.CLIFF || z === Z.WATER || z === Z.FOOT || z === Z.BRIDGE) return null;
      if (inside && (z !== Z.OPEN || !GRASS_LIKE.has(ground[idx(x, y)]))) return null;
      if (inside && Math.hypot(x + 0.5 - PCX, y + 0.5 - PCY) < PLAZA_R + 1.5) return null;
    }
    // commit
    for (let y = r.y0 - 2; y <= r.y1 + 2; y++) for (let x = r.x0 - 2; x <= r.x1 + 2; x++) {
      const i = idx(x, y);
      const inside = x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
      if (inside) { zone[i] = Z.FOOT; solid[i] = 1; ground[i] = T.DIRT_A; }
      else if (zone[i] === Z.OPEN) zone[i] = Z.YARD;
    }
    const b = { key, x: Math.round(px), y: Math.round(py), w: fw, h: fh, rect: r };
    buildings.push(b);
    // door apron + walk to the nearest path
    const doorCx = Math.floor(px / TILE), doorY = r.y1 + 1;
    for (const dx of [-1, 0]) {
      const x = doorCx + dx;
      if (inb(x, doorY) && (zone[idx(x, doorY)] === Z.YARD || zone[idx(x, doorY)] === Z.OPEN)) { ground[idx(x, doorY)] = T.GRAVEL; zone[idx(x, doorY)] = Z.PATH; }
    }
    let best = null, bd = 1e9;
    for (let y = doorY - 9; y <= doorY + 9; y++) for (let x = doorCx - 9; x <= doorCx + 9; x++) {
      if (!inb(x, y)) continue;
      const z = zone[idx(x, y)];
      if (z !== Z.PATH && z !== Z.PLAZA) continue;
      if (Math.abs(x - doorCx) <= 1 && Math.abs(y - doorY) <= 1) continue;
      const d = Math.hypot(x - doorCx, y - doorY);
      if (d < bd) { bd = d; best = { x: x + 0.5, y: y + 0.5 }; }
    }
    if (best) stampSegment({ x: doorCx, y: doorY + 0.5 }, best, 0.55, false, () => T.GRAVEL);
    return b;
  }

  const specs = [
    { key: 'chapel', ang: [-0.95, -0.25], side: -rs },
    { key: 'barn', ang: [0.25, 0.95], side: -rs },
    { key: 'house_1' }, { key: 'house_2' }, { key: 'house_3' },
    { key: 'house_1' }, { key: 'house_2' }, { key: 'house_3' }, { key: 'house_1' }, { key: 'house_2' },
  ];
  for (const s of specs) {
    let placed = null;
    for (let a = 0; a < 500 && !placed; a++) {
      let tx, ty;
      if (s.ang && a < 250) {
        // preferred quadrant: angle measured from the "away" side (side = -rs); ang in units of pi
        const t = (s.ang[0] + rng() * (s.ang[1] - s.ang[0])) * Math.PI;
        const r = 10 + rng() * 4;
        tx = PCX + s.side * Math.cos(t) * r; ty = PCY + Math.sin(t) * r;
      } else if (rng() < 0.55 || !pathSamples.length) {
        const r = 9.5 + rng() * 5, t = rng() * Math.PI * 2;
        tx = PCX + Math.cos(t) * r; ty = PCY + Math.sin(t) * r;
      } else {
        const ps = pick(pathSamples);
        const half = Math.max(TEX[s.key].w, TEX[s.key].h) / TILE / 2;
        const off = (2.2 + half + rng() * 1.5) * (rng() < 0.5 ? 1 : -1);
        tx = ps.x + ps.nx * off; ty = ps.y + ps.ny * off;
        if (Math.hypot(tx - PCX, ty - PCY) > 30) continue;
      }
      placed = tryBuilding(s.key, Math.round(tx * TILE), Math.round(ty * TILE));
    }
  }

  // ---- 7. graveyard next to the chapel ---------------------------------------
  const chapel = buildings.find((b) => b.key === 'chapel');
  if (chapel) {
    const gw = 6, gh = 4;
    const r = chapel.rect;
    const cands = [
      { x0: r.x1 + 2, y0: Math.round((r.y0 + r.y1) / 2 - gh / 2) },
      { x0: r.x0 - 1 - gw, y0: Math.round((r.y0 + r.y1) / 2 - gh / 2) },
      { x0: Math.round((r.x0 + r.x1) / 2 - gw / 2), y0: r.y0 - 1 - gh },
    ];
    if (rs > 0) cands.reverse();
    for (const c of cands) {
      let ok = true;
      for (let y = c.y0; y <= c.y0 + gh - 1 && ok; y++) for (let x = c.x0; x <= c.x0 + gw - 1; x++) {
        if (!inb(x, y)) { ok = false; break; }
        const z = zone[idx(x, y)];
        if ((z !== Z.OPEN && z !== Z.YARD) || !GRASS_LIKE.has(ground[idx(x, y)])) { ok = false; break; }
      }
      if (!ok) continue;
      for (let y = c.y0; y < c.y0 + gh; y++) for (let x = c.x0; x < c.x0 + gw; x++) { ground[idx(x, y)] = T.GRAVE_DIRT; zone[idx(x, y)] = Z.GRAVE; }
      for (let gy = 0; gy < gh; gy += 1.5) for (let gx = 0.5; gx < gw; gx += 1.4) {
        if (rng() < 0.15) continue;
        const px = (c.x0 + gx + 0.5) * TILE + jit(6), py = (c.y0 + gy + 0.7) * TILE + jit(5);
        addProp({ key: 'gravestone', x: Math.round(px), y: Math.round(py), solid: true, radius: 10, depthLayer: 'low', flipX: rng() < 0.5 });
      }
      // a dead tree at a corner
      const tx = (c.x0 - 0.6) * TILE, ty = (c.y0 - 0.4) * TILE;
      if (zoneAt(tx, ty) === Z.OPEN || zoneAt(tx, ty) === Z.YARD) addProp({ key: 'tree_dead', x: Math.round(tx), y: Math.round(ty), solid: true, radius: 12, depthLayer: 'high', scale: 1.1 });
      break;
    }
  }

  // ---- 8. fences around 2-3 house yards ---------------------------------------
  const houses = buildings.filter((b) => b.key.startsWith('house'));
  const fenceOk = (px, py) => { const z = zoneAt(px, py); return z === Z.OPEN || z === Z.YARD || z === Z.SAND; };
  for (const h of houses.slice(0, 3)) {
    const left0 = h.x - h.w / 2 - 68, top0 = h.y - h.h / 2 - 68;
    const rw = Math.ceil((h.w + 136) / 96) * 96, rh = Math.ceil((h.h + 136) / 96) * 96;
    const left = Math.round(h.x - rw / 2), top = Math.round(top0), right = left + rw, bottom = top + rh;
    void left0;
    const nW = rw / 96, nH = rh / 96;
    const gapStart = Math.floor(nW / 2) - 1, gapEnd = Math.floor(nW / 2); // 2 missing segments at the door
    for (let k = 0; k < nW; k++) {
      const x = left + 48 + k * 96;
      if (fenceOk(x, top)) addProp({ key: 'fence_h', x, y: top, solid: true, radius: 10, body: { w: 96, h: 14 }, depthLayer: 'low' });
      if (k >= gapStart && k <= gapEnd) continue;
      if (fenceOk(x, bottom)) addProp({ key: 'fence_h', x, y: bottom, solid: true, radius: 10, body: { w: 96, h: 14 }, depthLayer: 'low' });
    }
    for (let k = 0; k < nH; k++) {
      const y = top + 48 + k * 96;
      if (fenceOk(left, y)) addProp({ key: 'fence_v', x: left, y, solid: true, radius: 10, body: { w: 14, h: 96 }, depthLayer: 'low' });
      if (fenceOk(right, y)) addProp({ key: 'fence_v', x: right, y, solid: true, radius: 10, body: { w: 14, h: 96 }, depthLayer: 'low' });
    }
  }

  // ---- 9. torches ---------------------------------------------------------------
  const torches = [];
  const torchOk = (px, py) => {
    const z = zoneAt(px, py);
    if (z === Z.CLIFF || z === Z.WATER || z === Z.FOOT || z === Z.BRIDGE) return false;
    if (distSpawn(px, py) < TILE * 2.5) return false;
    if (anyWithin(px, py, 40)) return false;
    for (const t of torches) if (Math.hypot(t.x - px, t.y - py) < TILE * 3) return false;
    return true;
  };
  function addTorch(px, py, group) {
    if (!torchOk(px, py)) return false;
    const t = { x: Math.round(px), y: Math.round(py), group };
    torches.push(t); hashAdd({ x: t.x, y: t.y, radius: 10, torch: true });
    return true;
  }
  // plaza ring
  for (let k = 0; k < 6; k++) {
    const a0 = (k / 6) * Math.PI * 2 + Math.PI / 6;
    for (const da of [0, 0.18, -0.18, 0.36, -0.36]) {
      const a = a0 + da;
      const px = spawn.x + Math.cos(a) * TILE * 6.3, py = spawn.y + Math.sin(a) * TILE * 6.3;
      if (zoneAt(px, py) !== Z.PATH && addTorch(px, py, 'plaza')) break;
    }
  }
  // doors
  for (const b of buildings) {
    const dy = b.y + b.h / 2 + 22;
    if (!addTorch(b.x - 56, dy, 'door')) addTorch(b.x + 56, dy, 'door');
  }
  // bridge ends
  for (const br of bridges) {
    const ym = (br.y0 + br.y1 + 1) / 2 * TILE, xm = (br.x0 + br.x1 + 1) / 2 * TILE;
    if (br.horizontal) {
      addTorch((br.x0 - 0.7) * TILE, ym - TILE * 1.6, 'bridge'); addTorch((br.x1 + 1.7) * TILE, ym + TILE * 1.6, 'bridge');
    } else {
      addTorch(xm - TILE * 1.6, (br.y0 - 0.7) * TILE, 'bridge'); addTorch(xm + TILE * 1.6, (br.y1 + 1.7) * TILE, 'bridge');
    }
  }
  // along paths every ~7 tiles
  let acc = 3.5, sideFlip = 1;
  for (const pl of polylines) {
    if (pl.bridge) continue;
    for (let k = 0; k < pl.pts.length - 1; k++) {
      const a = pl.pts[k], b = pl.pts[k + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y); if (len < 0.01) continue;
      const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
      let t = acc;
      while (t < len) {
        const qx = a.x + (b.x - a.x) * t / len, qy = a.y + (b.y - a.y) * t / len;
        for (const s of [sideFlip, -sideFlip]) {
          const px = (qx + nx * 1.8 * s) * TILE, py = (qy + ny * 1.8 * s) * TILE;
          const z = zoneAt(px, py);
          if (z !== Z.PATH && z !== Z.PLAZA && addTorch(px, py, 'path')) { sideFlip = -sideFlip; break; }
        }
        t += 7;
      }
      acc = t - len;
    }
  }
  // trim to roughly TORCHES.count (drop path torches first)
  while (torches.length > TORCHES.count) {
    const i = torches.findIndex((t) => t.group === 'path');
    if (i < 0) break;
    const t = torches[i];
    torches.splice(i, 1);
    hashNear(t.x, t.y, 1, (e) => { if (e.torch && e.x === t.x && e.y === t.y) e.dead = true; return false; });
    // drop every other remaining path torch so spacing stays even
    const j = torches.findIndex((tt, k) => k > i && tt.group === 'path');
    if (j > 0 && torches.length > TORCHES.count) { const u = torches.splice(j, 1)[0]; hashNear(u.x, u.y, 1, (e) => { if (e.torch && e.x === u.x && e.y === u.y) e.dead = true; return false; }); }
  }

  // ---- 10. yard decorations: hay, carts, barrels, logs ---------------------------
  function placeAround(b, key, radius, opts = {}) {
    const half = Math.max(b.w, b.h) / 2;
    for (let a = 0; a < 40; a++) {
      const t = rng() * Math.PI * 2;
      const d = half + TILE * (2.6 + rng() * 1.4);
      const px = b.x + Math.cos(t) * d, py = b.y + Math.sin(t) * d;
      const z = zoneAt(px, py);
      if (z !== Z.OPEN && z !== Z.YARD) continue;
      if (!GRASS_LIKE.has(groundAt(px, py))) continue;
      if (distSpawn(px, py) < TILE * 3.5) continue;
      if (!canPlaceSolid(px, py, radius)) continue;
      addProp({ key, x: Math.round(px), y: Math.round(py), solid: true, radius, depthLayer: 'low', flipX: rng() < 0.5, ...opts });
      return true;
    }
    return false;
  }
  const barn = buildings.find((b) => b.key === 'barn');
  if (barn) {
    for (let k = 0; k < 4; k++) placeAround(barn, 'hay', 24);
    placeAround(barn, 'cart', 26, { body: { w: 88, h: 56 } });
    for (let k = 0; k < 3; k++) placeAround(barn, 'barrel', 16);
  }
  for (const h of houses) { if (rng() < 0.8) placeAround(h, 'barrel', 16); if (rng() < 0.3) placeAround(h, 'log', 14, { body: { w: 76, h: 22 } }); }
  if (chapel) placeAround(chapel, 'barrel', 16);
  // carts along paths
  for (let k = 0, placed = 0; k < 60 && placed < 2; k++) {
    const ps = pick(pathSamples);
    const s = rng() < 0.5 ? 1 : -1;
    const px = (ps.x + ps.nx * 2.3 * s) * TILE, py = (ps.y + ps.ny * 2.3 * s) * TILE;
    const z = zoneAt(px, py);
    if (z !== Z.OPEN && z !== Z.YARD) continue;
    if (distSpawn(px, py) < TILE * 4 || !canPlaceSolid(px, py, 26)) continue;
    addProp({ key: 'cart', x: Math.round(px), y: Math.round(py), solid: true, radius: 26, body: { w: 88, h: 56 }, depthLayer: 'low', flipX: rng() < 0.5 });
    placed++;
  }

  // ---- 11. distance-to-path field (Chebyshev, capped) ---------------------------
  const distPath = new Uint8Array(N).fill(99);
  {
    const q = [];
    for (let i = 0; i < N; i++) { const z = zone[i]; if (z === Z.PATH || z === Z.PLAZA || z === Z.FOOT || z === Z.BRIDGE || z === Z.GRAVE) { distPath[i] = 0; q.push(i); } }
    for (let h = 0; h < q.length; h++) {
      const i = q[h], x = i % W, y = (i - x) / W, d = distPath[i] + 1;
      if (d > 12) continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy; if (!inb(xx, yy)) continue;
        const j = idx(xx, yy); if (distPath[j] > d) { distPath[j] = d; q.push(j); }
      }
    }
  }

  // ---- 12. trees ------------------------------------------------------------------
  const order = new Uint32Array(N); for (let i = 0; i < N; i++) order[i] = i;
  for (let i = N - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = order[i]; order[i] = order[j]; order[j] = t; }
  let treeCount = 0;
  const MAX_TREES = 900;
  for (let k = 0; k < N && treeCount < MAX_TREES; k++) {
    const i = order[k];
    if (zone[i] !== Z.OPEN) continue;
    const x = i % W, y = (i - x) / W;
    if (!TREE_GROUND.has(ground[i])) continue;
    const f = forest[i];
    const cp = clamp((9 - edgeDist[i]) / 9, 0, 1);              // 1 at the cliff, 0 nine tiles in
    const grove = fbm(x * 0.045, y * 0.045, ns + 8);
    let p = 0.02 + 0.8 * Math.max(0, f - 0.42) / 0.58 + 0.85 * cp * cp + 0.6 * Math.max(0, grove - 0.58) / 0.42;
    p *= clamp((distPath[i] - 1.5) / 4, 0, 1);
    if (zone[i] === Z.OPEN && edgeDist[i] < 0.5) p = 0;
    if (rng() >= p) continue;
    const px = (x + 0.5) * TILE + jit(16), py = (y + 0.5) * TILE + jit(16);
    if (distSpawn(px, py) < TILE * 7) continue;
    const scale = 0.85 + rng() * 0.3;
    let key;
    const r = rng();
    if (cp > 0.5 || f > 0.55) key = r < 0.4 ? 'tree_pine_1' : r < 0.75 ? 'tree_pine_2' : r < 0.93 ? 'tree_pine_3' : (cp > 0.5 ? 'tree_dead' : 'tree_oak');
    else key = r < 0.45 ? 'tree_pine_1' : r < 0.6 ? 'tree_pine_2' : r < 0.9 ? 'tree_oak' : 'tree_dead';
    const radius = Math.round((key === 'tree_dead' ? 11 : key === 'tree_pine_3' ? 12 : 14) * scale);
    if (!canPlaceSolid(px, py, radius)) continue;
    addProp({ key, x: Math.round(px), y: Math.round(py), solid: true, radius, depthLayer: 'high', scale: +scale.toFixed(2), flipX: rng() < 0.5 });
    treeCount++;
    if (key.startsWith('tree_pine') && GRASS_LIKE.has(ground[i]) && rng() < 0.55) ground[i] = T.NEEDLES;
  }

  // needle floor only under actual tree cover; elsewhere fall back to dark grass
  for (let i = 0; i < N; i++) {
    if (ground[i] !== T.NEEDLES || zone[i] !== Z.OPEN) continue;
    const x = i % W, y = (i - x) / W;
    const cx = (x + 0.5) * TILE, cy = (y + 0.5) * TILE;
    const near = hashNear(cx, cy, 80, (e) => (!e.dead && e.key && e.key.startsWith('tree') && Math.hypot(e.x - cx, e.y - cy) < 80));
    if (!near) ground[i] = distPath[i] <= 2 ? T.GRASS_C : T.GRASS_DARK;
  }

  // ---- 13. shrubs, rocks, boulders, stumps -----------------------------------------
  let shrubs = 0, rocks = 0, boulders = 0, stumps = 0;
  for (let k = 0; k < N; k++) {
    const i = order[k];
    const z = zone[i];
    if (z !== Z.OPEN && z !== Z.SAND && z !== Z.YARD) continue;
    const x = i % W, y = (i - x) / W;
    const g = ground[i];
    const cp = clamp((6 - edgeDist[i]) / 6, 0, 1);
    const f = forest[i];
    const px = (x + 0.5) * TILE + jit(14), py = (y + 0.5) * TILE + jit(14);
    if (distSpawn(px, py) < TILE * 3.5) continue;
    const r = rng();
    if (z === Z.SAND) {
      if (r < 0.10 && rocks < 170) {
        const med = rng() < 0.35;
        if (med && !canPlaceSolid(px, py, 22)) continue;
        if (!med && anyWithin(px, py, 30)) continue;
        addProp({ key: med ? 'rock_med' : 'rock_small', x: Math.round(px), y: Math.round(py), solid: med, radius: med ? 22 : 8, depthLayer: 'low', flipX: rng() < 0.5 }); rocks++;
      } else if (r < 0.115 && boulders < 70 && canPlaceSolid(px, py, 40)) {
        addProp({ key: 'boulder_1', x: Math.round(px), y: Math.round(py), solid: true, radius: 40, depthLayer: 'low', flipX: rng() < 0.5 }); boulders++;
      }
      continue;
    }
    if (z === Z.YARD) {
      if (r < 0.02 && GRASS_LIKE.has(g) && !anyWithin(px, py, 40)) { addProp({ key: pick(['shrub_1', 'shrub_2', 'shrub_berry']), x: Math.round(px), y: Math.round(py), solid: false, radius: 12, depthLayer: 'low', flipX: rng() < 0.5 }); shrubs++; }
      continue;
    }
    // open ground
    const pShrub = 0.012 + 0.08 * Math.max(0, 0.12 - Math.abs(f - 0.5)) / 0.12 + 0.02 * (g === T.GRASS_FLOWERS);
    const pRock = 0.004 + 0.10 * cp * (g === T.ROCKY || g === T.SNOW_A || g === T.SNOW_B ? 1.6 : 1);
    const pBoulder = 0.05 * cp * cp + (edgeDist[i] < 1.2 ? 0.05 : 0);
    const pStump = f > 0.55 ? 0.012 : 0.002;
    if (r < pBoulder && boulders < 70) {
      const key = rng() < 0.5 ? 'boulder_1' : 'boulder_2';
      const radius = key === 'boulder_1' ? 40 : 46;
      if (!canPlaceSolid(px, py, radius)) continue;
      addProp({ key, x: Math.round(px), y: Math.round(py), solid: true, radius, depthLayer: 'low', flipX: rng() < 0.5 }); boulders++;
    } else if (r < pBoulder + pRock && rocks < 170) {
      const med = rng() < 0.4;
      if (med && !canPlaceSolid(px, py, 22)) continue;
      if (!med && anyWithin(px, py, 30)) continue;
      addProp({ key: med ? 'rock_med' : 'rock_small', x: Math.round(px), y: Math.round(py), solid: med, radius: med ? 22 : 8, depthLayer: 'low', flipX: rng() < 0.5 }); rocks++;
    } else if (r < pBoulder + pRock + pStump && stumps < 40 && GRASS_LIKE.has(g)) {
      const isLog = rng() < 0.35;
      if (!canPlaceSolid(px, py, isLog ? 20 : 12)) continue;
      if (isLog) addProp({ key: 'log', x: Math.round(px), y: Math.round(py), solid: true, radius: 14, body: { w: 76, h: 22 }, depthLayer: 'low', flipX: rng() < 0.5 });
      else addProp({ key: 'stump', x: Math.round(px), y: Math.round(py), solid: true, radius: 12, depthLayer: 'low', flipX: rng() < 0.5 });
      stumps++;
    } else if (r < pBoulder + pRock + pStump + pShrub && shrubs < 260 && GRASS_LIKE.has(g) && distPath[i] >= 1) {
      if (anyWithin(px, py, 34)) continue;
      addProp({ key: pick(['shrub_1', 'shrub_1', 'shrub_2', 'shrub_berry']), x: Math.round(px), y: Math.round(py), solid: false, radius: 12, depthLayer: 'low', flipX: rng() < 0.5, scale: +(0.85 + rng() * 0.35).toFixed(2) }); shrubs++;
    }
  }

  // ---- 14. walkability: flood fill from spawn, remove props that seal off regions ---
  const blocked = new Uint8Array(N);
  const reach = new Uint8Array(N);
  const cellProps = new Map(); // cell -> [prop]
  function rebuildBlocked() {
    blocked.set(solid); cellProps.clear();
    for (const p of props) {
      if (!p.solid || p.dead) continue;
      let hw, hh;
      if (p.body) { hw = p.body.w / 2 + PLAYER_R; hh = p.body.h / 2 + PLAYER_R; } else { hw = hh = p.radius + PLAYER_R; }
      const x0 = Math.max(0, Math.floor((p.x - hw) / TILE)), x1 = Math.min(W - 1, Math.floor((p.x + hw) / TILE));
      const y0 = Math.max(0, Math.floor((p.y - hh) / TILE)), y1 = Math.min(H - 1, Math.floor((p.y + hh) / TILE));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const cx = (x + 0.5) * TILE, cy = (y + 0.5) * TILE;
        const hit = p.body ? (Math.abs(cx - p.x) <= hw && Math.abs(cy - p.y) <= hh) : (Math.hypot(cx - p.x, cy - p.y) <= hw);
        if (!hit) continue;
        const i = idx(x, y);
        if (solid[i]) continue;
        blocked[i] = 1;
        let a = cellProps.get(i); if (!a) cellProps.set(i, a = []); a.push(p);
      }
    }
  }
  function flood() {
    reach.fill(0);
    const s = idx(spawnTile.x, spawnTile.y);
    if (blocked[s]) return 0;
    const q = [s]; reach[s] = 1; let n = 1;
    for (let h = 0; h < q.length; h++) {
      const i = q[h], x = i % W, y = (i - x) / W;
      const nb = [i - 1, i + 1, i - W, i + W];
      const okb = [x > 0, x < W - 1, y > 0, y < H - 1];
      for (let k = 0; k < 4; k++) { const j = nb[k]; if (okb[k] && !blocked[j] && !reach[j]) { reach[j] = 1; q.push(j); n++; } }
    }
    return n;
  }
  let removed = 0, reachable = 0, walkTotal = 0;
  for (let iter = 0; iter < 14; iter++) {
    rebuildBlocked();
    reachable = flood();
    walkTotal = 0; for (let i = 0; i < N; i++) if (!blocked[i]) walkTotal++;
    // props bordering both a reachable cell and an unreachable walkable cell
    const toRemove = new Set();
    for (const [i, list] of cellProps) {
      const x = i % W, y = (i - x) / W;
      let hasR = false, hasU = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy; if (!inb(xx, yy)) continue;
        const j = idx(xx, yy); if (blocked[j]) continue;
        if (reach[j]) hasR = true; else hasU = true;
      }
      if (hasR && hasU) for (const p of list) toRemove.add(p);
    }
    if (!toRemove.size) break;
    for (const p of toRemove) { p.dead = true; removed++; }
  }
  // final pass (in case the loop exited on iterations)
  rebuildBlocked(); reachable = flood(); walkTotal = 0; for (let i = 0; i < N; i++) if (!blocked[i]) walkTotal++;

  // mark boulder/building cells as solid for consumers (big rocks count as impassable cells)
  for (const p of props) if (!p.dead && p.solid && p.key.startsWith('boulder')) {
    const c = cellOf(p.x, p.y); if (inb(c.x, c.y)) solid[idx(c.x, c.y)] = 1;
  }

  // ---- 15. open cells + crates ------------------------------------------------------
  const walkable = new Uint8Array(N);
  for (let i = 0; i < N; i++) walkable[i] = reach[i] && !blocked[i] ? 1 : 0;
  const clearance = (x, y, r) => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const xx = x + dx, yy = y + dy; if (!inb(xx, yy)) return false;
      if (blocked[idx(xx, yy)]) return false;
    }
    return true;
  };
  const openCells = [];
  const crateCands = [];
  for (let k = 0; k < N; k++) {
    const i = order[k];
    if (!walkable[i]) continue;
    const x = i % W, y = (i - x) / W;
    if (clearance(x, y, 2)) openCells.push({ x: (x + 0.5) * TILE, y: (y + 0.5) * TILE });
    if (zone[i] !== Z.FOOT && clearance(x, y, 1) && Math.hypot(x - spawnTile.x, y - spawnTile.y) >= 4) crateCands.push({ x: (x + 0.5) * TILE, y: (y + 0.5) * TILE });
  }
  const crates = [];
  let minSp = TILE * 11, fails = 0, ci = 0;
  while (crates.length < CRATES.count && minSp >= TILE * 2.5 && crateCands.length) {
    const c = crateCands[ci++ % crateCands.length];
    let ok = true;
    for (const o of crates) if (Math.hypot(o.x - c.x, o.y - c.y) < minSp) { ok = false; break; }
    if (ok) { crates.push({ x: c.x, y: c.y }); fails = 0; } else if (++fails > 500) { fails = 0; minSp -= TILE; }
  }

  // ---- 16. well at the plaza (3 tiles north of spawn) ---------------------------------
  addProp({ key: 'well', x: spawn.x, y: spawn.y - TILE * 3, solid: true, radius: 32, depthLayer: 'low' });

  const outProps = props.filter((p) => !p.dead).map((p) => {
    const o = { key: p.key, x: p.x, y: p.y, solid: !!p.solid, radius: p.radius, depthLayer: p.depthLayer };
    if (p.scale !== undefined) o.scale = p.scale;
    if (p.flipX) o.flipX = true;
    if (p.rotation) o.rotation = p.rotation;
    if (p.body) o.body = p.body;
    return o;
  });

  return {
    seed, width: W, height: H, tileSize: TILE,
    ground, solid, zone, walkable,
    props: outProps,
    buildings: buildings.map((b) => ({ key: b.key, x: b.x, y: b.y, w: b.w, h: b.h })),
    bridges: bridges.map((b) => ({ x: (b.x0 + b.x1 + 1) / 2 * TILE, y: (b.y0 + b.y1 + 1) / 2 * TILE, horizontal: b.horizontal })),
    torches: torches.map((t) => ({ x: t.x, y: t.y })),
    crates,
    spawn,
    openCells,
    stats: { reachable, walkable: walkTotal, reachFrac: walkTotal ? reachable / walkTotal : 0, removedProps: removed, trees: treeCount, riverSide: rs },
  };
}

// ASCII rendering for tests / debugging
export function mapToAscii(map) {
  const { width: W, height: H, ground, solid } = map;
  const ch = new Array(W * H).fill(' ');
  for (let i = 0; i < W * H; i++) {
    const t = ground[i];
    let c = '.';
    if (t === T.CLIFF) c = '#';
    else if (t >= T.WATER_A && t <= T.WATER_DEEP) c = '~';
    else if (t === T.BRIDGE_H || t === T.BRIDGE_V) c = '=';
    else if (t === T.SAND) c = ':';
    else if (t === T.PATH_A || t === T.PATH_B) c = '+';
    else if (t === T.GRAVEL) c = 'o';
    else if (t === T.GRAVE_DIRT) c = 'x';
    else if (t === T.SNOW_A || t === T.SNOW_B) c = '*';
    else if (t === T.ROCKY) c = ',';
    else if (t === T.NEEDLES || t === T.GRASS_DARK) c = '"';
    else if (t === T.DIRT_A || t === T.DIRT_B || t === T.MUD) c = '-';
    if (solid[i] && c === '-') c = 'H';
    ch[i] = c;
  }
  for (const p of map.props) {
    const x = Math.floor(p.x / TILE), y = Math.floor(p.y / TILE);
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    if (p.key.startsWith('tree')) ch[y * W + x] = 'T';
    else if (p.key.startsWith('boulder')) ch[y * W + x] = 'O';
  }
  for (const t of map.torches) ch[Math.floor(t.y / TILE) * W + Math.floor(t.x / TILE)] = 'i';
  for (const c of map.crates) ch[Math.floor(c.y / TILE) * W + Math.floor(c.x / TILE)] = 'c';
  ch[Math.floor(map.spawn.y / TILE) * W + Math.floor(map.spawn.x / TILE)] = '@';
  const rows = [];
  for (let y = 0; y < H; y++) rows.push(ch.slice(y * W, (y + 1) * W).join(''));
  return rows.join('\n');
}

export { SOLID_TILES };

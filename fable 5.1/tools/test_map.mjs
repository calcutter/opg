// node tools/test_map.mjs [seed ...]   - generates maps, checks invariants, prints an ASCII map
import { generateMap, mapToAscii, Z } from '../src/world/MapGenerator.js';
import { MAP_W, MAP_H, TILE, T, TORCHES, CRATES, TEX } from '../src/config.js';

const seeds = process.argv.slice(2).map(Number).filter((n) => !Number.isNaN(n));
if (!seeds.length) seeds.push(1, 2, 3, 7, 42, 1234, 98765, 31337);

let failed = 0;
const check = (cond, msg) => { if (!cond) { failed++; console.log('  FAIL:', msg); } };
const isWater = (t) => t >= T.WATER_A && t <= T.WATER_DEEP;

for (const seed of seeds) {
  const t0 = performance.now();
  const m = generateMap(seed);
  const ms = (performance.now() - t0).toFixed(1);
  const cell = (px, py) => m.ground[Math.floor(py / TILE) * MAP_W + Math.floor(px / TILE)];
  const zoneAt = (px, py) => m.zone[Math.floor(py / TILE) * MAP_W + Math.floor(px / TILE)];
  console.log(`seed ${seed}: ${ms} ms, buildings ${m.buildings.length}, props ${m.props.length} (trees ${m.stats.trees}), torches ${m.torches.length}, crates ${m.crates.length}, bridges ${m.bridges.length}, open ${m.openCells.length}, reach ${(m.stats.reachFrac * 100).toFixed(1)}%, removed ${m.stats.removedProps}`);

  check(m.width === MAP_W && m.height === MAP_H && m.ground.length === MAP_W * MAP_H, 'size');
  check(m.solid[Math.floor(m.spawn.y / TILE) * MAP_W + Math.floor(m.spawn.x / TILE)] === 0, 'spawn solid');
  check(m.walkable[Math.floor(m.spawn.y / TILE) * MAP_W + Math.floor(m.spawn.x / TILE)] === 1, 'spawn walkable');
  check(m.stats.reachFrac >= 0.85, `reachability ${m.stats.reachFrac}`);
  check(m.buildings.length >= 7, `buildings ${m.buildings.length}`);
  check(m.bridges.length >= 2, `bridges ${m.bridges.length}`);
  check(Math.abs(m.torches.length - TORCHES.count) <= 6, `torches ${m.torches.length}`);
  check(m.crates.length === CRATES.count, `crates ${m.crates.length}`);
  check(m.openCells.length >= 400, `openCells ${m.openCells.length}`);
  // same seed -> same map
  const m2 = generateMap(seed);
  check(m2.ground.every((v, i) => v === m.ground[i]) && m2.props.length === m.props.length, 'determinism');
  // border cells cliff
  let border = true;
  for (let x = 0; x < MAP_W; x++) border &&= m.ground[x] === T.CLIFF && m.ground[(MAP_H - 1) * MAP_W + x] === T.CLIFF;
  for (let y = 0; y < MAP_H; y++) border &&= m.ground[y * MAP_W] === T.CLIFF && m.ground[y * MAP_W + MAP_W - 1] === T.CLIFF;
  check(border, 'border cliff');
  // props off water / buildings / spawn
  for (const p of m.props) {
    const z = zoneAt(p.x, p.y);
    check(!isWater(cell(p.x, p.y)), `prop ${p.key} on water at ${p.x},${p.y}`);
    check(z !== Z.FOOT && z !== Z.CLIFF, `prop ${p.key} on building/cliff at ${p.x},${p.y}`);
    check(p.key === 'well' || Math.hypot(p.x - m.spawn.x, p.y - m.spawn.y) >= 3 * TILE - 1, `prop ${p.key} near spawn`);
    check(TEX[p.key], `unknown tex ${p.key}`);
  }
  // solid prop spacing (player radius 18 must pass) - sample pairs
  const solids = m.props.filter((p) => p.solid && !p.body && p.key !== 'gravestone');
  let tight = 0;
  for (let i = 0; i < solids.length; i++) for (let j = i + 1; j < solids.length; j++) {
    const a = solids[i], b = solids[j];
    if (Math.hypot(a.x - b.x, a.y - b.y) < a.radius + b.radius + 36) tight++;
  }
  check(tight === 0, `${tight} solid prop pairs too close`);
  // torches / crates on walkable non-solid ground
  for (const t of m.torches) check(!m.solid[Math.floor(t.y / TILE) * MAP_W + Math.floor(t.x / TILE)], `torch on solid at ${t.x},${t.y}`);
  for (const c of m.crates) {
    check(m.walkable[Math.floor(c.y / TILE) * MAP_W + Math.floor(c.x / TILE)] === 1, `crate not walkable at ${c.x},${c.y}`);
    check(Math.hypot(c.x - m.spawn.x, c.y - m.spawn.y) >= 3 * TILE, 'crate near spawn');
  }
  // buildings don't overlap each other / water / paths
  for (let i = 0; i < m.buildings.length; i++) {
    const a = m.buildings[i];
    for (let j = i + 1; j < m.buildings.length; j++) {
      const b = m.buildings[j];
      const overlap = Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 2 * TILE && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + 2 * TILE;
      check(!overlap, `buildings ${a.key}/${b.key} too close`);
    }
    for (let y = a.y - a.h / 2 + 4; y < a.y + a.h / 2; y += TILE) for (let x = a.x - a.w / 2 + 4; x < a.x + a.w / 2; x += TILE) {
      const g = cell(x, y);
      check(!isWater(g) && g !== T.PATH_A && g !== T.PATH_B && g !== T.CLIFF, `building ${a.key} over water/path/cliff`);
    }
  }
  // bridges: every bridge row spans full water width (no water cell adjacent horizontally to a bridge_h)
  for (let y = 0; y < MAP_H; y++) for (let x = 1; x < MAP_W - 1; x++) {
    const g = m.ground[y * MAP_W + x];
    if (g === T.BRIDGE_H) check(!isWater(m.ground[y * MAP_W + x - 1]) && !isWater(m.ground[y * MAP_W + x + 1]), `bridge_h at ${x},${y} ends in water`);
  }
  if (seed === seeds[0]) console.log(mapToAscii(m));
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);

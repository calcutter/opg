import { MAP_W, MAP_H, TILE, CRATE, TORCH } from '../config';
import { Rng } from '../core/Rng';
import { Terrain } from '../core/types';
import type { MapData, PropSpec, CrateSpec, TorchSpec, LootKind } from '../core/types';
import { propMeta } from '../core/Assets';

/**
 * Procedurally generates the mountain village.
 *
 * OWNER: agent A3. This placeholder is deliberately crude — it exists only so the rest of
 * the game runs. The real generator must produce, in this order:
 *   1. elevation + moisture value-noise -> Terrain per tile (grass / dirt / rocky / snow)
 *   2. a meandering stream from the north edge to the south-east with mud banks and
 *      2 bridges, marked WaterDeep (blocked) in the middle and WaterShallow at the edges
 *   3. 6-10 buildings on flattened plots, with footprints written into `blocked`
 *   4. a dirt/gravel path network linking the plots
 *   5. scattered trees / shrubs / rocks / boulders / fences / props (Poisson-disc,
 *      never on paths, plots or water), with `body` filled in from the manifest
 *   6. crates (CRATE.count) and torches (TORCH.count), with the guaranteed weapon crates
 *   7. a reachability flood-fill from playerSpawn; clear anything unreachable
 *
 * Must be fully deterministic for a given seed.
 */
export function generateMap(seed: number): MapData {
  const rng = new Rng(seed);
  const terrain = new Uint8Array(MAP_W * MAP_H);
  const blocked = new Uint8Array(MAP_W * MAP_H);
  const open = new Uint8Array(MAP_W * MAP_H);

  for (let i = 0; i < terrain.length; i++) {
    terrain[i] = Terrain.Grass;
    open[i] = 1;
  }
  // Border wall so nothing walks off the map.
  for (let x = 0; x < MAP_W; x++) {
    for (const y of [0, 1, MAP_H - 2, MAP_H - 1]) {
      blocked[y * MAP_W + x] = 1; open[y * MAP_W + x] = 0;
      terrain[y * MAP_W + x] = Terrain.Rocky;
    }
  }
  for (let y = 0; y < MAP_H; y++) {
    for (const x of [0, 1, MAP_W - 2, MAP_W - 1]) {
      blocked[y * MAP_W + x] = 1; open[y * MAP_W + x] = 0;
      terrain[y * MAP_W + x] = Terrain.Rocky;
    }
  }

  const center = { x: (MAP_W * TILE) / 2, y: (MAP_H * TILE) / 2 };
  const props: PropSpec[] = [];
  const treeKeys = ['tree_pine_a', 'tree_pine_b', 'tree_pine_c'];
  for (let i = 0; i < 260; i++) {
    const key = rng.pick(treeKeys);
    const meta = propMeta(key);
    const x = rng.float(140, MAP_W * TILE - 140);
    const y = rng.float(140, MAP_H * TILE - 140);
    if (Math.hypot(x - center.x, y - center.y) < 400) continue;
    props.push({ key, x, y, group: 'tree', canopy: !!meta?.canopy });
  }

  const crates: CrateSpec[] = [];
  const loots: LootKind[] = [];
  for (const [k, n] of Object.entries(CRATE.guaranteed)) {
    for (let i = 0; i < n; i++) loots.push(k as LootKind);
  }
  while (loots.length < CRATE.count) {
    loots.push(rng.weighted(CRATE.lootWeights as Record<LootKind, number>));
  }
  rng.shuffle(loots);
  for (let i = 0; i < CRATE.count; i++) {
    crates.push({
      x: rng.float(200, MAP_W * TILE - 200),
      y: rng.float(200, MAP_H * TILE - 200),
      loot: loots[i],
    });
  }

  const torches: TorchSpec[] = [];
  for (let i = 0; i < TORCH.count; i++) {
    torches.push({
      x: rng.float(200, MAP_W * TILE - 200),
      y: rng.float(200, MAP_H * TILE - 200),
    });
  }

  return {
    seed, width: MAP_W, height: MAP_H,
    terrain, blocked, open,
    props, buildings: [], bridges: [], torches, crates,
    playerSpawn: { x: center.x, y: center.y },
    villageCenter: center,
  };
}

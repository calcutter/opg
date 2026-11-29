import { WORLD_W, WORLD_H } from '../config';

/**
 * Uniform-grid spacing accelerator for the scatter pass — the cheap half of a
 * Poisson-disc sampler. Each entry is a disc; `free` reports whether a candidate keeps
 * at least `max(rCandidate, rExisting)` px clear of everything already placed.
 *
 * OWNER: agent A3.
 */
export class SpaceHash {
  private readonly cell: number;
  private readonly cols: number;
  private readonly rows: number;
  /** Flat [x, y, r, x, y, r, ...] per bucket. */
  private readonly buckets: number[][];
  private maxR = 0;

  constructor(cell = 64) {
    this.cell = cell;
    this.cols = Math.ceil(WORLD_W / cell) + 1;
    this.rows = Math.ceil(WORLD_H / cell) + 1;
    this.buckets = new Array(this.cols * this.rows);
  }

  private bucket(cx: number, cy: number): number[] | undefined {
    if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) return undefined;
    return this.buckets[cy * this.cols + cx];
  }

  free(x: number, y: number, r: number): boolean {
    const span = Math.ceil((r + this.maxR) / this.cell);
    const cx = Math.floor(x / this.cell);
    const cy = Math.floor(y / this.cell);
    for (let j = cy - span; j <= cy + span; j++) {
      for (let i = cx - span; i <= cx + span; i++) {
        const b = this.bucket(i, j);
        if (!b) continue;
        for (let k = 0; k < b.length; k += 3) {
          const need = Math.max(r, b[k + 2]);
          const dx = x - b[k];
          const dy = y - b[k + 1];
          if (dx * dx + dy * dy < need * need) return false;
        }
      }
    }
    return true;
  }

  insert(x: number, y: number, r: number): void {
    if (r > this.maxR) this.maxR = r;
    const cx = Math.floor(x / this.cell);
    const cy = Math.floor(y / this.cell);
    if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) return;
    const idx = cy * this.cols + cx;
    const b = this.buckets[idx] ?? (this.buckets[idx] = []);
    b.push(x, y, r);
  }
}

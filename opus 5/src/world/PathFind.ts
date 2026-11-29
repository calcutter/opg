/**
 * 4-way A* over a per-tile cost grid, used by MapGen to route the village paths.
 * Reuses its scratch buffers between searches so routing a dozen edges costs nothing.
 *
 * OWNER: agent A3.
 */
export class AStar {
  private readonly w: number;
  private readonly h: number;
  private readonly g: Float32Array;
  private readonly from: Int32Array;
  private readonly stamp: Int32Array;
  private readonly heapIdx: Int32Array;
  private readonly heapKey: Float32Array;
  private heapLen = 0;
  private run = 0;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    const n = w * h;
    this.g = new Float32Array(n);
    this.from = new Int32Array(n);
    this.stamp = new Int32Array(n);
    this.heapIdx = new Int32Array(n + 1);
    this.heapKey = new Float32Array(n + 1);
  }

  private push(id: number, key: number): void {
    let i = ++this.heapLen;
    this.heapIdx[i] = id;
    this.heapKey[i] = key;
    while (i > 1) {
      const p = i >> 1;
      if (this.heapKey[p] <= this.heapKey[i]) break;
      const ti = this.heapIdx[p]; const tk = this.heapKey[p];
      this.heapIdx[p] = this.heapIdx[i]; this.heapKey[p] = this.heapKey[i];
      this.heapIdx[i] = ti; this.heapKey[i] = tk;
      i = p;
    }
  }

  private pop(): number {
    if (this.heapLen === 0) return -1;
    const top = this.heapIdx[1];
    this.heapIdx[1] = this.heapIdx[this.heapLen];
    this.heapKey[1] = this.heapKey[this.heapLen];
    this.heapLen--;
    let i = 1;
    for (;;) {
      const l = i << 1;
      const r = l + 1;
      let m = i;
      if (l <= this.heapLen && this.heapKey[l] < this.heapKey[m]) m = l;
      if (r <= this.heapLen && this.heapKey[r] < this.heapKey[m]) m = r;
      if (m === i) break;
      const ti = this.heapIdx[m]; const tk = this.heapKey[m];
      this.heapIdx[m] = this.heapIdx[i]; this.heapKey[m] = this.heapKey[i];
      this.heapIdx[i] = ti; this.heapKey[i] = tk;
      i = m;
    }
    return top;
  }

  /**
   * Cheapest route from (sx, sy) to (tx, ty) over `cost` (Infinity = impassable).
   * Returns a flat [x, y, x, y, ...] path from start to goal, or null if unreachable.
   */
  find(cost: Float32Array, sx: number, sy: number, tx: number, ty: number): Int32Array | null {
    const { w, h } = this;
    if (sx < 0 || sy < 0 || tx < 0 || ty < 0 || sx >= w || sy >= h || tx >= w || ty >= h) return null;
    const start = sy * w + sx;
    const goal = ty * w + tx;
    if (!Number.isFinite(cost[start]) || !Number.isFinite(cost[goal])) return null;

    const token = ++this.run;
    this.heapLen = 0;
    this.stamp[start] = token;
    this.g[start] = 0;
    this.from[start] = -1;
    this.push(start, 0);

    let found = false;
    while (this.heapLen > 0) {
      const id = this.pop();
      if (id === goal) { found = true; break; }
      const cx = id % w;
      const cy = (id - cx) / w;
      const gc = this.g[id];
      for (let d = 0; d < 4; d++) {
        const nx = cx + (d === 0 ? 1 : d === 1 ? -1 : 0);
        const ny = cy + (d === 2 ? 1 : d === 3 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nid = ny * w + nx;
        const c = cost[nid];
        if (!Number.isFinite(c)) continue;
        const ng = gc + c;
        if (this.stamp[nid] === token && this.g[nid] <= ng) continue;
        this.stamp[nid] = token;
        this.g[nid] = ng;
        this.from[nid] = id;
        // Admissible heuristic: the cheapest tile cost in the grid is ~0.25.
        const hh = (Math.abs(nx - tx) + Math.abs(ny - ty)) * 0.2;
        this.push(nid, ng + hh);
      }
    }
    if (!found) return null;

    let len = 0;
    for (let id = goal; id !== -1; id = this.from[id]) len++;
    const out = new Int32Array(len * 2);
    let k = len - 1;
    for (let id = goal; id !== -1; id = this.from[id]) {
      out[k * 2] = id % w;
      out[k * 2 + 1] = Math.floor(id / w);
      k--;
    }
    return out;
  }
}

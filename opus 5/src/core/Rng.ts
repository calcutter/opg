/** Small, fast, seedable PRNG (mulberry32). Deterministic across platforms. */
export class Rng {
  private s: number;

  constructor(seed = Date.now() >>> 0) {
    this.s = seed >>> 0 || 1;
  }

  /** 0..1 */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** min..max inclusive of min, exclusive of max */
  float(min: number, max: number): number { return min + this.next() * (max - min); }
  /** integer in [min, max] inclusive */
  int(min: number, max: number): number { return Math.floor(min + this.next() * (max - min + 1)); }
  bool(p = 0.5): boolean { return this.next() < p; }
  sign(): number { return this.next() < 0.5 ? -1 : 1; }
  pick<T>(arr: readonly T[]): T { return arr[Math.floor(this.next() * arr.length)]; }

  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  /** Weighted pick. `weights` maps key -> relative weight. */
  weighted<K extends string>(weights: Record<K, number>): K {
    let total = 0;
    for (const k in weights) total += weights[k];
    let r = this.next() * total;
    for (const k in weights) {
      r -= weights[k];
      if (r <= 0) return k as K;
    }
    return Object.keys(weights)[0] as K;
  }

  /** Random point on a ring. */
  onRing(cx: number, cy: number, rMin: number, rMax: number): { x: number; y: number } {
    const a = this.next() * Math.PI * 2;
    const r = Math.sqrt(this.float(rMin * rMin, rMax * rMax));
    return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
  }
}

/** 2D value noise with smooth interpolation — enough for terrain, cheap and seedable. */
export class ValueNoise {
  private p: Float32Array;
  private size = 256;
  private mask = 255;

  constructor(seed: number) {
    const rng = new Rng(seed);
    this.p = new Float32Array(this.size * this.size);
    for (let i = 0; i < this.p.length; i++) this.p[i] = rng.next();
  }

  private at(x: number, y: number): number {
    return this.p[((y & this.mask) << 8) | (x & this.mask)];
  }

  /** Single octave. */
  raw(x: number, y: number): number {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = this.at(xi, yi), b = this.at(xi + 1, yi);
    const c = this.at(xi, yi + 1), d = this.at(xi + 1, yi + 1);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  }

  /** Fractal sum, result roughly 0..1. */
  fbm(x: number, y: number, octaves = 4, lacunarity = 2, gain = 0.5): number {
    let f = 1, amp = 1, sum = 0, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += this.raw(x * f, y * f) * amp;
      norm += amp;
      f *= lacunarity;
      amp *= gain;
    }
    return sum / norm;
  }
}

/** Linear interpolation across a sorted [time, value] curve. */
export function sampleCurve(curve: readonly [number, number][], t: number): number {
  if (t <= curve[0][0]) return curve[0][1];
  const last = curve[curve.length - 1];
  if (t >= last[0]) return last[1];
  for (let i = 1; i < curve.length; i++) {
    const [t1, v1] = curve[i];
    if (t <= t1) {
      const [t0, v0] = curve[i - 1];
      const k = (t - t0) / (t1 - t0 || 1);
      return v0 + (v1 - v0) * k;
    }
  }
  return last[1];
}

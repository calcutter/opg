/** Tiny deterministic PRNG used to make a run reproducible from runState.seed. */
export class SeededRandom {
  constructor(seed = 1) {
    this.state = (seed >>> 0) || 0x6d2b79f5;
  }

  next() {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  between(min, max) { return Math.floor(this.next() * (max - min + 1)) + min; }
  real(min, max) { return min + this.next() * (max - min); }
  chance(probability) { return this.next() < probability; }
  pick(items) { return items[Math.floor(this.next() * items.length)]; }
}

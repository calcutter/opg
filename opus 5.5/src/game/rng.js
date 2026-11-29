// Seeded RNG (mulberry32) + helpers. Deterministic for MapGen.
export function makeRng(seed) {
    let a = seed >>> 0;
    const next = () => {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const rng = {
        next,
        float: (min = 0, max = 1) => min + next() * (max - min),
        int: (min, max) => Math.floor(min + next() * (max - min + 1)), // inclusive
        chance: (p) => next() < p,
        pick: (arr) => arr[Math.floor(next() * arr.length)],
        shuffle: (arr) => {
            for (let i = arr.length - 1; i > 0; i--) {
                const j = Math.floor(next() * (i + 1));
                [arr[i], arr[j]] = [arr[j], arr[i]];
            }
            return arr;
        }
    };
    return rng;
}

export const randomSeed = () => (Math.random() * 0xffffffff) >>> 0;

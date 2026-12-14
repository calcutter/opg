// One flood per player tile change, shared by the whole horde. Buckets also
// index nearby obstacles for continuous, sub-tile actor motion.
const tile = 24
const clamp = (n, a, b) => Math.min(b, Math.max(a, n))
export function makeTerrain({ width, height, solids }, crates) {
  const cols = Math.ceil(width / tile),
    rows = Math.ceil(height / tile)
  const blocked = new Uint16Array(rows * cols)
  const distance = new Int32Array(rows * cols)
  const queue = new Int32Array(rows * cols)
  const buckets = Array.from({ length: rows * cols }, () => [])
  const index = (x, y) => Math.floor(y / tile) * cols + Math.floor(x / tile)
  const sides = [1, -1, cols, -cols]
  let centre = -1
  function add(wall, delta) {
    const { x, y, w, h } = wall
    const left = Math.max(0, Math.floor((x - w / 2 - 48) / tile))
    const top = Math.max(0, Math.floor((y - h / 2 - 48) / tile))
    const right = Math.min(cols - 1, Math.floor((x + w / 2 + 48) / tile))
    const bottom = Math.min(rows - 1, Math.floor((y + h / 2 + 48) / tile))
    for (let j = top; j <= bottom; j++)
      for (let i = left; i <= right; i++) {
        const k = j * cols + i
        if (Math.abs(x - (i + 0.5) * tile) < w / 2 + 19 && Math.abs(y - (j + 0.5) * tile) < h / 2 + 19)
          blocked[k] += delta
        if (delta === 1) buckets[k].push(wall)
        else buckets[k].splice(buckets[k].indexOf(wall), 1)
      }
    centre = -1
  }
  for (const wall of solids) add(wall, 1)
  for (const crate of crates) add(crate, 1)
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      if (!i || !j || i === cols - 1 || j === rows - 1) blocked[j * cols + i]++
    }
  function flood({ x, y }) {
    let root = index(x, y)
    if (root === centre) return
    if (blocked[root]) {
      let nearest = Infinity
      for (let j = -3; j <= 3; j++)
        for (let i = -3; i <= 3; i++) {
          const k = index(x, y) + j * cols + i
          if (!blocked[k] && k > 0 && k < blocked.length && i * i + j * j < nearest) {
            root = k
            nearest = i * i + j * j
          }
        }
    }
    if (root === centre) return
    centre = root
    distance.fill(-1)
    if (blocked[root]) return
    distance[root] = 0
    queue[0] = root
    let count = 1
    for (let n = 0; n < count; n++) {
      const k = queue[n]
      for (let i = 0; i < 4; i++) {
        const next = k + sides[i]
        if (distance[next] === -1 && !blocked[next]) {
          distance[next] = distance[k] + 1
          queue[count++] = next
        }
      }
    }
  }
  function target({ x, y }, player) {
    const k = index(x, y)
    if (distance[k] >= 0 && distance[k] < 4) return player
    let best = k,
      cost = distance[k] > 0 ? distance[k] : Infinity
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const q = k + j * cols + i
        if (distance[q] >= 0 && distance[q] < cost) {
          if (i && j && !blocked[k] && (blocked[k + i] || blocked[k + j * cols])) continue
          best = q
          cost = distance[q]
        }
      }
    if (best === k) return player
    return { x: ((best % cols) + 0.5) * tile, y: (Math.floor(best / cols) + 0.5) * tile }
  }
  function move(actor, dx, dy) {
    // Divide large impulses so a shove can't cross the middle of a thin wall.
    const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 16)
    for (let i = 0; i < steps; i++) moveStep(actor, dx / steps, dy / steps)
  }
  function moveStep(actor, dx, dy) {
    const r = actor.r
    const near = buckets[index(actor.x, actor.y)]
    actor.x = clamp(actor.x + dx, r, width - r)
    for (const w of near) {
      if (Math.abs(actor.x - w.x) < w.w / 2 + r && Math.abs(actor.y - w.y) < w.h / 2 + r) {
        actor.x = w.x + (actor.x < w.x ? -1 : 1) * (w.w / 2 + r)
      }
    }
    actor.y = clamp(actor.y + dy, r, height - r)
    for (const w of near) {
      if (Math.abs(actor.x - w.x) < w.w / 2 + r && Math.abs(actor.y - w.y) < w.h / 2 + r) {
        actor.y = w.y + (actor.y < w.y ? -1 : 1) * (w.h / 2 + r)
      }
    }
    actor.x = clamp(actor.x, r, width - r)
    actor.y = clamp(actor.y, r, height - r)
  }
  return {
    move,
    flood,
    target,
    remove: (crate) => add(crate, -1),
    open: (x, y) => x > 40 && x < width - 40 && y > 40 && y < height - 40 && distance[index(x, y)] >= 0,
  }
}

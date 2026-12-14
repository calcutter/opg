import { dice, prepareArt } from './terrainArt.js'
import { roads, width, height, ground } from './terrainGround.js'

export function createWorld(scene, seed = Math.floor(Math.random() * 4294967296)) {
  prepareArt(scene)
  const random = dice(seed),
    int = (n) => Math.floor(random(n)),
    jitter = (n) => int(2 * n + 1) - n
  const path = roads(random)
  const floor = ground(scene, random, path)
  const solids = [],
    crates = [],
    torches = [],
    windows = [],
    occupied = [],
    smoke = [],
    fires = [],
    tall = []
  const key = (name, id = 0) => 'village-' + name + id
  function sprite(name, id, x, y, scale = 3) {
    const s = scene.add.image(x, y, key(name, id)).setOrigin(0.5, 1).setScale(scale).setDepth(y)
    return s
  }
  function block(x, y, w, h, solid = true) {
    const b = { x, y, w, h }
    if (solid) solids.push(b)
    occupied.push(b)
  }
  function clear(x, y, w, h) {
    return !occupied.some((b) => Math.abs(b.x - x) * 2 < b.w + w && Math.abs(b.y - y) * 2 < b.h + h)
  }
  function house(x, y, id = int(4)) {
    const bottom = y + 105
    const img = sprite('house', id, x, bottom)
    tall.push(img)
    block(x, y, 293, 185)
    floor.shadow(x, bottom - 32, 178, 48)
    for (const offset of [-84, 81]) windows.push({ x: x + offset, y: bottom - 84 })
    windows.push({ x: x - 3, y: bottom - 156 })
    const sx = x + (id % 2 ? -84 : 87)
    for (let i = 0; i < 4; i++) {
      const img = sprite('smoke', 0, sx, bottom - 283).setDepth(bottom + 1)
      smoke.push({ img, x: sx, y: bottom - 283, phase: (i + random(0.5)) / 4 })
    }
  }
  function torch(x, y) {
    floor.shadow(x, y - 4, 24, 10)
    fires.push(sprite('torch', 0, x, y))
    torches.push({ x, y: y - 82 })
    block(x, y - 7, 19, 18)
  }
  function crate(x, y) {
    crates.push({ x, y })
    block(x, y, 112, 112, false)
  }
  function prop(kind, x, y, scale) {
    const id = kind === 'fir' || kind === 'shrub' ? int(3) : kind === 'rock' ? int(2) : 0
    const [w, h, shadow] = {
      fir: [14, 10, 21],
      rock: [39, 21, 24],
      shrub: [21, 10, 15],
      fence: [70, 6, 36],
    }[kind]
    const bottom = y + scale * h * 0.5
    const s = sprite(kind, id, x, bottom, scale)
    if (kind === 'fir' || kind === 'rock') tall.push(s)
    if (kind !== 'fence') s.setFlipX(!!int(2))
    block(x, y, w * scale, h * scale, kind !== 'shrub')
    floor.shadow(x, y + scale * h * 0.22, scale * shadow, scale * h * 0.48)
  }

  // A hand-composed central square gives each run a playable and well-lit start.
  block(2400, 1600, 295, 235, false)
  house(2028, 1368, 0)
  house(2860, 1320, 1)
  house(2760, 2020, 2)
  torch(2229, 1519)
  torch(2670, 1480)
  torch(2160, 1839)
  torch(2940, 1842)
  crate(2145, 1564)
  crate(2589, 1732)
  crate(2487, 1287)
  crate(1986, 1860)
  prop('fence', 2010, 1755, 2.85)
  prop('fir', 1785, 1500, 3.72)
  prop('fir', 1854, 1530, 2.6)
  prop('fir', 3006, 1557, 3.5)
  prop('fir', 2637, 1350, 2.8)
  prop('rock', 1875, 1764, 3.6)
  prop('fir', 1815, 1965, 3.7)
  prop('fir', 2082, 2061, 3.55)
  prop('fir', 2160, 2076, 2.6)
  prop('rock', 2580, 1944, 2.3)
  prop('shrub', 1956, 1488, 3)
  prop('shrub', 2865, 1440, 2.7)
  prop('shrub', 1830, 1815, 2.7)
  prop('shrub', 2220, 1956, 3)

  function townSquare(x, y) {
    return Math.abs(x - 2400) < 700 && Math.abs(y - 1600) < 435
  }
  for (let j = -2; j <= 2; j++)
    for (let i = -2; i <= 2; i++) {
      const x = path.roadX(i, 1600 + j * 685),
        y = path.roadY(j, x)
      for (const s of [-1, 1]) {
        const tx = x + 135 * s + jitter(30),
          ty = y + jitter(105)
        if (!townSquare(tx, ty) && clear(tx, ty, 100, 100) && Math.abs(path.creek(tx) - ty) > 85)
          torch(tx, ty)
        const cx = tx + s * 95,
          cy = ty + jitter(58)
        if (
          !townSquare(cx, cy) &&
          clear(cx, cy, 145, 145) &&
          cx > 60 &&
          cx < width - 60 &&
          cy > 60 &&
          cy < height - 60 &&
          Math.abs(path.creek(cx) - cy) > 79
        )
          crate(cx, cy)
      }
    }
  // The slopes between intersections vary from run to run.
  for (let i = 0; i < 600; i++) {
    const x = 195 + int(width - 390),
      y = 160 + int(height - 320)
    if (
      housesNearCentre(x, y) ||
      Math.abs(y - path.creek(x)) < 210 ||
      path.distance(x, y) < 235 ||
      !clear(x, y, 455, 350)
    )
      continue
    house(x, y)
    if (windows.length >= 90) break
  }
  function housesNearCentre(x, y) {
    return Math.abs(x - 2400) < 840 && Math.abs(y - 1600) < 555
  }
  for (let i = 0; i < 220; i++) {
    const x = 58 + int(width - 116),
      y = 65 + int(height - 130)
    if (!townSquare(x, y) && clear(x, y, 200, 180) && Math.abs(y - path.creek(x)) > 100) {
      crate(x, y)
      if (crates.length >= 85) break
    }
  }
  for (let i = 0; i < 1900; i++) {
    const x = int(width),
      y = int(height)
    const center = townSquare(x, y)
    const kind = center
      ? 'shrub'
      : random() < 0.5
        ? 'fir'
        : random() < 0.49
          ? 'shrub'
          : random() < 0.83
            ? 'rock'
            : 'fence'
    const scale = kind === 'fir' ? 2.25 + random(1.6) : kind === 'fence' ? 2.6 : 1.37 + random(2)
    const w = kind === 'fence' ? 250 : kind === 'shrub' ? 90 : 145
    const h = kind === 'fir' ? 195 : kind === 'shrub' ? 85 : 110
    if (
      path.distance(x, y) < (kind === 'shrub' ? 90 : 126) ||
      Math.abs(y - path.creek(x)) < 90 ||
      !clear(x, y, w, h)
    )
      continue
    if (
      kind === 'fir' &&
      crates.some((c) => c.y < y && y - c.y < 72 * scale && Math.abs(x - c.x) < 25 * scale)
    )
      continue
    if (center && (Math.abs(x - 2400) < 250 || random() > 0.15)) continue
    prop(kind, x, y, scale)
  }
  // Wild pines beyond the paths at the map edge
  for (const s of [0, 1]) {
    for (let x = 0; x <= width; x += 85 + int(58)) {
      const y = s * height + (s ? -1 : 1) * int(75)
      if (clear(x, y, 105, 100)) prop('fir', x, y, 2 + random(2))
    }
    for (let y = 70; y < height; y += 100 + int(60)) {
      const x = s * width + (s ? -1 : 1) * int(70)
      if (clear(x, y, 105, 100)) prop('fir', x, y, 2.4 + random(1.4))
    }
  }
  floor.build()
  const current = scene.add.graphics().setDepth(-400)
  const ripples = Array.from({ length: 180 }, () => ({
    x: int(width),
    dy: jitter(28),
    phase: random(),
    speed: 0.35 + random(0.4),
  }))
  let last = -1
  function update(dt, time, player) {
    const tick = Math.floor(time * 9)
    if (last === tick) return
    last = tick
    const cam = scene.cameras.main
    const x = cam.scrollX + cam.width / 2,
      y = cam.scrollY + cam.height / 2
    current.clear()
    if (y < 1200)
      for (const r of ripples) {
        if (Math.abs(x - r.x) > 845) continue
        const phase = (time * r.speed + r.phase) % 1
        const u = r.x + Math.round(phase * 22) * 3
        const v = path.creek(u) + r.dy
        if (path.distance(u, v) < 145) continue
        const size = Math.sin(phase * Math.PI)
        current.fillStyle(0xb8f9eb, size * 0.76).fillRect(u, v, 3 + Math.round(size * 5) * 3, 3)
      }
    fires.forEach((f, i) => {
      if (Math.abs(x - f.x) < 880 && Math.abs(y - f.y) < 640) f.setTexture(key('torch', (tick + i) % 4))
    })
    for (const puff of smoke) {
      const { img, phase } = puff
      const visible = Math.abs(x - puff.x) < 900 && Math.abs(y - puff.y) < 700
      img.setVisible(visible)
      if (!visible) continue
      const t = (time * 0.31 + phase) % 1
      img
        .setPosition(puff.x + Math.round(t * t * 52 + Math.sin(7 * t) * 5), puff.y - Math.round(110 * t))
        .setAlpha(0.43 * (1 - t))
        .setScale(1 + t * 3)
    }
    const hero = player || { x, y }
    for (const s of tall) {
      const under =
        Math.abs(s.x - hero.x) < s.displayWidth * 0.48 && hero.y < s.y && hero.y > s.y - s.displayHeight
      s.setAlpha(under ? 0.42 : 1)
    }
  }
  return { width, height, seed, solids, torches, windows, crates, update }
}

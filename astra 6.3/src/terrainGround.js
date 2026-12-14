import { pen } from './terrainArt.js'

export const width = 4800,
  height = 3200
const nx = width / 3,
  ny = 34 * 32

// Continuous paths through a loose grid. Every crossroads joins four neighboring squares.
export function roads(random) {
  const a = random(6),
    b = random(6)
  const dx = (y) => 52 * Math.sin(y / 196 + a) + 26 * Math.sin(y / 80 + b)
  const dy = (x) => 57 * Math.sin(x / 210 + b) + 18 * Math.sin(x / 66 + a)
  const xShift = dx(1600),
    yShift = dy(2400)
  const bend = (d) => Math.max(0, 1 - Math.abs(d) / 490)
  function roadX(i, y) {
    return Math.round(2400 + 1070 * i + dx(y) - xShift * bend(y - 1600))
  }
  function roadY(j, x) {
    return Math.round(1600 + 685 * j + dy(x) - yShift * bend(x - 2400))
  }
  const creek = (x) => 550 + Math.round(Math.sin(x / 163 + a) * 54 + Math.sin(x / 61 + b) * 14)
  function distance(x, y) {
    const rx = Math.round((x - 2400) / 1070),
      ry = Math.round((y - 1600) / 685)
    return Math.min(Math.abs(x - roadX(rx, y)), Math.abs(y - roadY(ry, x)))
  }
  return { roadX, roadY, distance, creek }
}

function noise(random, scale) {
  const w = Math.ceil(nx / scale) + 2
  const heights = Float32Array.from({ length: w * (2 + Math.ceil(ny / scale)) }, () => random(2) - 1)
  return (x, y) => {
    const dx = x / scale,
      dy = y / scale
    const i = (dy | 0) * w + (dx | 0)
    const u = dx % 1,
      v = dy % 1
    return (
      (heights[i] * (1 - u) + heights[i + 1] * u) * (1 - v) +
      (heights[i + w] * (1 - u) + heights[i + w + 1] * u) * v
    )
  }
}

export function ground(scene, random, path) {
  const name = 'village-floor'
  const tex = scene.textures.exists(name)
    ? scene.textures.get(name)
    : scene.textures.createCanvas(name, nx, ny)
  const ctx = tex.context
  const { int, box, oval, pick, line } = pen(ctx, random)
  const grass = [0x405833, 0x526737, 0x60773e, 0x6e8543, 0x788f47, 0x84984e, 0x90a454, 0xa2ac5b]
  const mud = [0x755237, 0x86613f, 0x94704c, 0xa37a50, 0xb28a5d, 0xbc9461, 0xc5a06c, 0xd3ae73]
  const water = [0x2a4d58, 0x275663, 0x316475, 0x347184, 0x428594, 0x5b9e9b, 0x76ad9d, 0x99c2a6]
  const wide = noise(random, 41),
    middle = noise(random, 12),
    detail = noise(random, 4)
  const rgba = ctx.createImageData(nx, ny)
  const biome = new Uint8Array(nx * ny)
  const xs = Array.from({ length: ny }, (_, y) => path.roadX(0, y * 3))
  for (let x = 0; x < nx; x++) {
    const road = path.roadY(0, x * 3)
    const river = path.creek(x * 3)
    for (let y = 0; y < ny; y++) {
      const i = y * nx + x
      const a = wide(x, y),
        b = middle(x, y),
        c = detail(x, y)
      const grain = random() - 0.5
      const texture = a * 2.3 + b * 1.6 + c + grain * 0.84
      const u = Math.abs(((x * 3 - xs[y] + 5350 + 535) % 1070) - 535)
      const v = Math.abs(((y * 3 - road + 3425 + 342.5) % 685) - 342.5)
      const d = Math.min(u, v) - Math.max(0, 160 - u - v) * 0.66
      const side = d - 75 - 22 * a - 11 * b - 6 * c + 14 * grain
      const bank = Math.abs(y * 3 - river) - 62 + 15 * b + 7 * c
      let colors = grass,
        shade = 3.55 + texture
      if (side < 0) {
        colors = mud
        biome[i] = 1
        shade = 4.7 + texture * 0.85 - Math.max(0, 1 + side / 24) * 2.4
        if (d > 32 && d < 39) shade -= 0.6
      } else if (side < 8) shade -= 1
      if (bank < 0) {
        colors = water
        biome[i] = 2
        shade = 3 + texture * 0.7 - bank * 0.018
        if (bank > -11) shade = 1.6 + b + c
      } else if (bank < 10) shade -= 1.6
      const color = colors[Math.max(0, Math.min(7, shade | 0))]
      rgba.data[i * 4] = color >> 16
      rgba.data[i * 4 + 1] = (color >> 8) & 255
      rgba.data[i * 4 + 2] = color & 255
      rgba.data[i * 4 + 3] = 255
    }
  }
  ctx.putImageData(rgba, 0, 0)
  // Tufts, pebbles, trail pavers, and scattered meadow flowers.
  for (let i = 0; i < 41000; i++) {
    const x = int(nx),
      y = int(ny),
      type = biome[y * nx + x]
    if (type === 2) {
      box(x, y, 1 + int(5), 1, pick(['#8ac3b5', '#55949a', '#38747c', '#235565']))
    } else if (type === 1) {
      if (!int(15)) {
        const w = int(5) + 2,
          h = int(2) + 1
        oval(x, y, w, h, '#8d6747')
        oval(x, y - 1, w, h, pick(['#b19a74', '#c5ab7e', '#a68c6c']))
        box(x - w + 1, y - 1 - h, w, 1, '#d3b388')
      } else box(x, y, 1 + int(3), 1, pick(['#936c49', '#cea674', '#cba673', '#ab8053']))
    } else {
      const color = pick(['#546934', '#607739', '#98aa55', '#889d47', '#a1af53'])
      box(x, y, 1 + int(3), 1, color)
      if (!int(6)) {
        box(x - 1, y, 6, 1, '#516538')
        line(x - 1, y - 2, x, y - 1, color)
        box(x + 1, y - 2 - int(3), 1, 3, color)
        line(x + 2, y - 1, x + 4, y - 3, color)
        if (!int(8)) {
          const petal = pick(['#f0da83', '#efae46', '#b4b8eb', '#e5debe'])
          for (let j = 0; j < 3; j++) box(x + int(10) - 4, y - int(5) - 2, 2, 1 + int(2), petal)
        }
      }
    }
  }
  // Shallow mountain stream. Boards run across the paths on either side.
  for (let i = -2; i <= 2; i++) {
    let x = path.roadX(i, 550)
    const y = Math.round(path.creek(x) / 3)
    x = Math.round(path.roadX(i, y * 3) / 3)
    box(x - 27, y - 29, 55, 62, '#412f2b')
    for (let j = -30; j < 30; j += 4) {
      box(x - 28 + int(2), y + j, 56, 3, pick(['#b8844d', '#93613b', '#a97540']))
      box(x - 27, y + j, 54, 1, '#cea36a')
      for (const s of [-1, 1]) box(x + s * 24, y + j + 1, 2, 1, '#50362b')
    }
    for (const s of [-1, 1]) {
      const px = x + s * 27
      box(px - 2, y - 32, 4, 62, '#543b33')
      box(px - 1, y - 32, 2, 62, '#ad7947')
      for (let j = -32; j <= 32; j += 16) {
        box(px - 3, y + j - 4, 7, 10, '#4c312c')
        box(px - 3, y + j - 4, 7, 6, '#cd975b')
        box(px - 2, y + j - 3, 5, 4, '#98633c')
      }
    }
  }
  return {
    shadow(x, y, w, h) {
      x = Math.round(x / 3)
      y = Math.round(y / 3)
      w = Math.ceil(w / 3)
      h = Math.ceil(h / 3)
      oval(x + 4, y + 2, w + 4, h + 2, 'rgba(24,31,39,.21)')
      oval(x, y, w, h, 'rgba(21,25,35,.43)')
    },
    build() {
      tex.refresh()
      tex.setFilter(1)
      const data = Array.from({ length: ny / 32 }, (_, j) =>
        Array.from({ length: nx / 32 }, (_, i) => (j * nx) / 32 + i),
      )
      const map = scene.make.tilemap({ data, tileWidth: 32, tileHeight: 32 })
      const set = map.addTilesetImage(name, name, 32, 32, 0, 0, 0)
      return map.createLayer(0, set).setScale(3).setDepth(-500)
    },
  }
}

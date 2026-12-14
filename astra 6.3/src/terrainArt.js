// Original alpine village sprites. Work in single pixels and scale the whole world by three.
export function dice(seed) {
  return (n = 1) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return (seed / 4294967296) * n
  }
}

export function pen(ctx, random) {
  const int = (n) => Math.floor(random(n))
  const pick = (palette) => palette[int(palette.length)]
  function box(x, y, w, h, c) {
    ctx.fillStyle = c
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
  }
  function line(x, y, r, b, c, size = 1) {
    const n = Math.ceil(Math.max(1, Math.abs(x - r), Math.abs(y - b)))
    for (let i = 0; i <= n; i++) box(x + ((r - x) * i) / n, y + ((b - y) * i) / n, size, size, c)
  }
  function oval(x, y, w, h, c) {
    for (let i = -h; i <= h; i++) {
      const half = Math.round(w * Math.sqrt(1 - (i * i) / (h * h)))
      box(x - half, y + i, half * 2 + 1, 1, c)
    }
  }
  function poly(p, c) {
    const ys = p.map((a) => a[1])
    for (let y = Math.min(...ys); y <= Math.max(...ys); y++) {
      const cuts = []
      for (let i = 0; i < p.length; i++) {
        const [x1, y1] = p[i],
          [x2, y2] = p[(i + 1) % p.length]
        if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y))
          cuts.push(Math.round(x1 + ((x2 - x1) * (y - y1)) / (y2 - y1)))
      }
      cuts.sort((a, b) => a - b)
      for (let i = 0; i < cuts.length; i += 2) box(cuts[i], y, cuts[i + 1] - cuts[i] + 1, 1, c)
    }
  }
  return { int, pick, box, line, oval, poly }
}

const dark = '#20212a',
  beam = '#553730',
  bark = '#82513a',
  wood = '#b17a4a',
  light = '#daa466'

function cottage(p, variant) {
  const { int, pick, box, line, poly } = p
  const [edge, shade, mid, lit, shine] = [
    ['#512734', '#7c383a', '#a3493c', '#ba5d42', '#e28951'],
    ['#243143', '#354256', '#475b6d', '#597481', '#809998'],
    ['#49303a', '#6c4140', '#895546', '#a66e4a', '#cd9055'],
    ['#24323c', '#31464e', '#415e64', '#547878', '#79a18a'],
  ][variant]
  // Stone footing and hewn log walls
  box(8, 48, 96, 43, dark)
  for (let i = 0; i < 10; i++) {
    const y = 49 + 4 * i
    box(10, y, 92, 3, i < 3 ? beam : bark)
    for (let j = 0; j < 12; j++)
      box(10 + int(86), y + int(3), 1 + int(6), 1, i < 3 ? dark : pick([beam, wood]))
    box(9, y, 3, 3, wood)
    box(100, y, 3, 3, beam)
  }
  for (let i = 0; i < 2; i++) {
    for (let x = 9; x < 101; x += 9) {
      const y = 83 + i * 4
      box(x, y, 8, 3, pick(['#706663', '#55545a', '#837568']))
      box(x, y, 6, 1, '#978779')
    }
  }
  for (const x of [12, 41, 68, 96]) {
    box(x, 51, 4, 39, dark)
    box(x + 1, 52, 2, 36, beam)
    box(x + 1, 58, 1, 28, wood)
  }
  // Recessed doorway with steps, brass knob, transom
  box(45, 62, 23, 29, dark)
  box(47, 63, 18, 25, wood)
  for (let i = 0; i < 4; i++) {
    box(48 + i * 4, 65, 4, 24, beam)
    box(48 + i * 4, 67, 3, 21, bark)
  }
  for (const y of [70, 85]) box(48, y, 6, 2, dark)
  box(60, 77, 2, 2, '#ffd668')
  box(48, 63, 16, 4, dark)
  for (let x = 49; x < 64; x += 4) box(x, 64, 2, 2, '#ffb23f')
  for (let i = 0; i < 3; i++) {
    box(44 - i * 2, 88 + i * 3, 24 + i * 4, 3, dark)
    box(45 - i * 2, 88 + i * 3, 22 + i * 4, 2, i === 0 ? '#98867b' : '#716764')
  }
  function window(x, y, w, h) {
    box(x - w - 2, y - h - 2, w * 2 + 5, h * 2 + 6, dark)
    box(x - w - 1, y - h - 1, w * 2 + 3, h * 2 + 3, wood)
    box(x - w, y - h, w * 2 + 1, h * 2 + 1, '#e97728')
    box(x - w + 1, y - h + 1, w * 2 - 1, h * 2 - 1, '#ffb733')
    box(x - w + 1, y - h + 2, w * 2 - 1, h + 1, '#ffea8a')
    box(x, y - h - 1, 1, h * 2 + 3, beam)
    box(x - w - 1, y, w * 2 + 3, 1, beam)
    box(x - w - 3, y + h + 2, w * 2 + 7, 1, light)
  }
  for (const x of [28, 83]) {
    for (const s of [-1, 1]) {
      box(x + 9 * s - 2, 62, 5, 15, beam)
      for (let i = 0; i < 5; i++) box(x + 9 * s - 2, 63 + i * 3, 4, 2, wood)
    }
    window(x, 69, 6, 6)
  }
  // Tiled roof, with staggered courses and broken tips
  poly(
    [
      [12, 8],
      [99, 8],
      [111, 55],
      [0, 55],
    ],
    dark,
  )
  for (let i = 0; i < 9; i++) {
    const y = 9 + 5 * i
    const left = 13 - i * 1.3,
      right = 111 - left
    box(left, y, right - left, 6, edge)
    for (let x = left; x < right - 2;) {
      const w = Math.min(right - x, 5 + int(5))
      const h = 4 + int(2)
      box(x, y, w - 1, h, i === 0 ? shade : pick([mid, mid, lit, mid, shade]))
      box(x, y + h - 1, w - 1, 1, shade)
      if (int(4) === 1) box(x + 1, y + 1, 2, 1, shine)
      x += w
    }
  }
  box(10, 6, 91, 4, edge)
  for (let x = 11; x < 101; x += 7) {
    box(x, 6, 6, 3, lit)
    box(x, 6, 5, 1, shine)
  }
  for (const s of [-1, 1]) {
    line(54 + 43 * s, 8, 54 + 53 * s, 51, beam, 4)
    line(54 + 43 * s, 8, 54 + 53 * s, 51, wood, 2)
  }
  box(1, 53, 109, 3, beam)
  box(1, 53, 109, 1, wood)
  for (let x = 5; x < 109; x += 8) box(x, 55, 3, 3, dark)
  // Gable over the entrance
  poly(
    [
      [31, 55],
      [55, 20],
      [80, 55],
      [70, 61],
      [41, 61],
    ],
    dark,
  )
  poly(
    [
      [36, 53],
      [55, 26],
      [74, 53],
      [68, 58],
      [43, 58],
    ],
    bark,
  )
  for (let i = -6; i <= 6; i++) {
    const y = 28 + 4 * Math.abs(i)
    box(54 + i * 3, y, 1, 58 - y, beam)
  }
  for (const s of [-1, 1]) {
    line(53, 17, 28 * s + 53, 53, dark, 6)
    line(53, 17, 28 * s + 53, 53, shade, 4)
    line(54, 17, 28 * s + 54, 53, lit, 2)
    line(54, 24, 25 * s + 54, 56, wood, 2)
  }
  window(55, 45, 5, 6)
  box(35, 57, 41, 4, dark)
  box(35, 57, 41, 2, wood)
  // Masonry chimney
  const x = variant % 2 ? 23 : 80
  box(x, 1, 11, 22, dark)
  for (let i = 0; i < 5; i++) {
    box(x + 1, 2 + i * 4, 9, 3, '#70575a')
    box(x + 1, 2 + i * 4, 4 + (i % 2) * 2, 3, '#a7806a')
    box(x + 1, 2 + i * 4, 3, 1, '#c79c79')
  }
  box(x - 2, 1, 15, 4, dark)
  box(x - 1, 1, 13, 2, '#9d8470')
  // Mosses catch on the eaves
  for (let i = 0; i < 65; i++) {
    const j = int(2)
    const x = (j ? 90 : 5) + int(15),
      y = 47 + int(9) + int(4)
    box(x, y, 2 + int(3), 2, pick(['#405637', '#657438', '#8f9a42', '#304334']))
  }
}

function fir(p, variant) {
  const { box, int, line, poly, pick } = p
  const [ink, deep, mid, top, tip] = [
    ['#162c2b', '#1d4034', '#266043', '#428054', '#78a45a'],
    ['#122931', '#193e3e', '#255554', '#3b7564', '#639668'],
    ['#1b302c', '#284333', '#3b603a', '#598046', '#8eab55'],
  ][variant % 3]
  box(24, 45, 8, 39, dark)
  box(25, 67, 6, 16, beam)
  box(25, 70, 2, 12, bark)
  line(26, 78, 21, 84, beam, 2)
  line(29, 78, 34, 84, beam, 2)
  for (let i = 0; i < 6; i++) {
    const y = 70 - i * 10
    const w = 25 - i * 3.6
    poly(
      [
        [1 + 28 - w, y + 1],
        [28, y - 20],
        [27 + w, y + 1],
        [28, y + 6],
      ],
      ink,
    )
    for (let j = 0; j < 2 * w; j++) {
      const dx = j - w,
        dy = Math.round((Math.abs(dx) / w) * 8)
      const h = 3 + int(4)
      const base = y - 6 + dy + int(4)
      box(28 + dx, base - h, 2, h + 2, ink)
      box(28 + dx, base - h, 2, h, deep)
    }
    for (let j = 0; j < 4 * w; j++) {
      const dx = (int(2) ? -1 : 1) * int(w)
      const y2 = y - 14 + (Math.abs(dx) / w) * 10 + int(5)
      const c = dx < 3 ? pick([mid, mid, top]) : pick([deep, mid])
      line(27 + dx, y2, 27 + dx * 1.1, y2 + 2 + int(4), c, 2)
      if (int(6) === 0) box(27 + dx, y2 + 1, 2 + int(3), 1, dx < 0 ? tip : top)
    }
  }
  for (let i = 0; i < 9; i++) line(27, 1, 25 + int(6), 8 + int(3), i % 2 ? top : mid, 2)
  box(27, 0, 1, 4, tip)
}

function shrub(p, v) {
  const { box, oval, int, pick } = p
  for (const [x, y, w, h] of [
    [8, 14, 8, 6],
    [23, 14, 8, 6],
    [16, 10, 10, 9],
    [15, 16, 9, 5],
  ]) {
    oval(x, y, w, h, '#1c3832')
    oval(x, y - 1, w - 1, h - 1, '#375a32')
    for (let j = 0; j < 38; j++) {
      const dx = int(w * 1.5) - w * 0.75
      const dy = int(h + 2) - h
      box(
        x + dx,
        y + dy,
        2 + int(2),
        2,
        pick(dy < -3 ? ['#6b8c39', '#8aab4a', '#789634'] : ['#52763a', '#426b34']),
      )
    }
    if (v)
      for (let j = 0; j < 3; j++) box(x + int(7) - 4, y - int(5), 2, 2, v === 1 ? '#eb6344' : '#ece79c')
  }
}

function rock(p, v) {
  const { box, int, poly, line } = p
  poly(
    [
      [0, 22],
      [5, 9],
      [14, 2],
      [28, 1],
      [38, 9],
      [43, 24],
      [35, 31],
      [12, 32],
      [2, 29],
    ],
    '#24313a',
  )
  poly(
    [
      [1, 22],
      [6, 10],
      [15, 3],
      [28, 2],
      [37, 10],
      [41, 23],
      [28, 28],
      [9, 27],
    ],
    '#55606a',
  )
  poly(
    [
      [1, 22],
      [6, 10],
      [15, 3],
      [28, 2],
      [32, 7],
      [18, 15],
      [9, 27],
    ],
    '#78848a',
  )
  poly(
    [
      [6, 11],
      [15, 3],
      [28, 2],
      [32, 7],
      [20, 10],
    ],
    '#a7afaa',
  )
  poly(
    [
      [23, 26],
      [30, 16],
      [32, 7],
      [37, 11],
      [41, 23],
      [32, 27],
    ],
    '#414b59',
  )
  line(16, 14, 11, 19, '#95a19c')
  line(17, 15, 21, 16, '#424e55')
  line(23, 26, 24, 21, '#303d4c')
  if (v)
    for (let i = 0; i < 65; i++) {
      const x = int(13),
        y = int(6)
      box(8 + x - y * 0.6, 7 + y - x * 0.3, 2 + int(3), 2, ['#465e37', '#6a803b', '#91ac51'][int(3)])
    }
}

function fence(p) {
  const { box, line, int } = p
  for (const y of [6, 14]) {
    line(0, y, 66, y + 1, dark, 5)
    line(0, y, 66, y + 1, bark, 3)
    box(0, y, 70, 1, wood)
  }
  for (const x of [2, 32, 62]) {
    box(x, 1, 6, 23, dark)
    box(x + 1, 1, 4, 22, bark)
    box(x + 1, 1, 1, 21, wood)
    box(x + 1, 0, 4, 2, light)
    for (const y of [7, 15]) box(x + 1 + int(2), y, 2, 2, dark)
  }
}

function torch(p, i) {
  const { box, line, oval, poly } = p
  box(7, 15, 4, 20, dark)
  box(8, 16, 1, 18, wood)
  for (const s of [-1, 1]) line(8, 34, 8 + s * 5, 35, dark, 2)
  box(4, 12, 10, 6, dark)
  box(2, 11, 14, 3, '#57352c')
  for (let x = 5; x < 14; x += 3) line(x, 12, x, 17, '#aa6333')
  oval(9, 10, 6, 3, '#ff7020')
  poly(
    [
      [3, 12],
      [4, 4 + (i % 3)],
      [7, 8],
      [10 - i, 0],
      [12, 8],
      [14, 4],
      [14, 12],
    ],
    '#ff8f1f',
  )
  oval(9, 10, 4, 3, '#ffca32')
  poly(
    [
      [6, 12],
      [8, 5 + (i % 3)],
      [10, 9],
      [12, 7],
      [12, 12],
    ],
    '#fff69d',
  )
}

export function prepareArt(scene) {
  const random = dice(87239)
  function make(name, w, h, count, paint) {
    for (let i = 0; i < count; i++) {
      const key = 'village-' + name + i
      if (scene.textures.exists(key)) continue
      const t = scene.textures.createCanvas(key, w, h)
      paint(pen(t.context, random), i)
      t.refresh()
      t.setFilter(1)
    }
  }
  make('house', 112, 97, 4, cottage)
  make('fir', 56, 86, 3, fir)
  make('rock', 44, 33, 2, rock)
  make('shrub', 33, 22, 3, shrub)
  make('fence', 71, 24, 1, fence)
  make('torch', 18, 37, 4, torch)
  make('smoke', 14, 12, 1, ({ oval }) => {
    oval(5, 6, 5, 4, '#c5cee0')
    oval(9, 4, 4, 4, '#c5cee0')
    oval(8, 8, 4, 3, '#c5cee0')
  })
}

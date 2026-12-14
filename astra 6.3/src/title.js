import { dusk } from './dusk'
export function title() {
  dusk(document.querySelector('#land'))
  const logo = document.querySelector('#logo'),
    c = logo.getContext('2d')
  // Carved block lettering with stepped outlines, bevels and a chipped limestone face.
  const glyphs = [
    ['01111110', '11111111', '11000011', '11000011', '11000011', '11000011', '11111111', '01111110'],
    ['11111110', '11111111', '11000011', '11000011', '11111111', '11111110', '11000000', '11000000'],
    ['01111110', '11111111', '11000001', '11000000', '11001111', '11000011', '11111111', '01111110'],
  ]
  let seed = 77
  const rnd = (n) => Math.floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * n)
  const box = (x, y, w, h, col) => {
    c.fillStyle = col
    c.fillRect(x, y, w, h)
  }
  function each(fn) {
    glyphs.forEach((rows, g) =>
      rows.forEach((row, j) =>
        [...row].forEach((v, i) => {
          if (v === '1')
            fn(
              6 + 66 * g + 7 * i,
              4 + 7 * j,
              rows[j - 1]?.[i] !== '1',
              rows[j + 1]?.[i] !== '1',
              row[i - 1] !== '1',
            )
        }),
      ),
    )
  }
  each((x, y) => box(x - 3, y - 3, 13, 21, '#050b1c'))
  each((x, y) => box(x - 1, y - 1, 9, 15, '#643533'))
  each((x, y) => box(x, y, 7, 11, '#ae6341'))
  each((x, y, top, bottom, left) => {
    let col = y < 29 ? '#fff5d4' : y < 45 ? '#f8e3ac' : '#ebc789'
    box(x, y, 7, 7, col)
    if (top) box(x, y, 7, 2, '#fffff2')
    if (left) box(x, y, 1, 7, '#fffce0')
    if (bottom) box(x, y + 5, 7, 2, '#ca874e')
    if (rnd(3) === 0) box(x + rnd(5), y + rnd(6), 2, 1, '#aa502c44')
    if (bottom && rnd(4) === 0) box(x + 3, y + 4, 2, 4, '#a86040')
  })
  const a = document.querySelector('#air').getContext('2d')
  const sparks = Array.from({ length: 59 }, () => [rnd(480), rnd(130), rnd(10)])
  function drift(ms) {
    requestAnimationFrame(drift)
    if (document.querySelector('#menu').hidden) return
    const t = ms / 1000
    a.clearRect(0, 0, 480, 300)
    for (let [x, y, z] of sparks) {
      let h = (y + t * (2 + z)) % 130
      a.globalAlpha = Math.sin((h * Math.PI) / 130) * (0.6 + 0.34 * Math.sin(t * 3 + x))
      a.fillStyle = z < 4 ? '#ff853a' : '#ffe391'
      a.fillRect(Math.floor(x + Math.sin(t + y) * 6), Math.floor(300 - h), z > 7 ? 2 : 1, 1)
    }
    for (let j = 0; j < 37; j++) {
      a.globalAlpha = 0.22 + 0.2 * Math.sin(t * 2 + j)
      a.fillStyle = j % 2 ? '#b4f7fd' : '#ffca77'
      a.fillRect(
        Math.floor(309 + (j % 2) * 29 + 9 * Math.sin(j * 32 + t)),
        209 + ((j * 11) % 33) + (j % 5),
        2 + (j % 6),
        1,
      )
    }
  }
  requestAnimationFrame(drift)
}

// Hand-plotted 480x300 title landscape. A seeded brush keeps the ridges and stars stable.
export function dusk(canvas) {
  const c = canvas.getContext('2d')
  let seed = 218
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const r = (n) => Math.floor(rand() * n)
  const rect = (x, y, w, h, color) => {
    c.fillStyle = color
    c.fillRect(Math.floor(x), Math.floor(y), w, h)
  }
  function line(x, y, u, v, color, w = 1) {
    let n = Math.max(Math.abs(u - x), Math.abs(v - y), 1)
    for (let i = 0; i <= n; i++) rect(x + ((u - x) * i) / n, y + ((v - y) * i) / n, w, w, color)
  }
  function disk(x, y, r, color) {
    for (let i = -r; i <= r; i++) {
      let d = Math.round(Math.sqrt(r * r - i * i))
      rect(x - d, y + i, 2 * d + 1, 1, color)
    }
  }
  function glow(x, y, r, color) {
    const g = c.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, color)
    g.addColorStop(1, 'transparent')
    rect(x - r, y - r, 2 * r, 2 * r, g)
  }
  function gradient(y, h, ...colors) {
    const g = c.createLinearGradient(0, y, 0, y + h)
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v))
    rect(0, y, 480, h, g)
  }
  gradient(0, 205, '#080e28', '#163464', '#3888a0', '#96cec0')
  glow(339, 66, 135, '#63dfef99')
  for (let i = 0; i < 520; i++) {
    let x = r(480),
      y = r(130)
    rect(x, y, 1, 1, ['#91d4eb', '#5888b4', '#ffffff', '#4876a1'][r(4)])
    if (i % 36 === 0) {
      rect(x - 1, y, 3, 1, '#afecff')
      rect(x, y - 2, 1, 5, '#afecff')
      glow(x, y, 6, '#d5f3ff66')
    }
  }
  for (let i = 0; i < 6; i++) disk(339, 66, 32 + 3 * i, '#bbfff50d')
  disk(339, 66, 31, '#d7fadc')
  disk(340, 65, 29, '#fff8ce')
  for (let i = 0; i < 56; i++) {
    const x = r(54) - 27,
      y = r(54) - 27
    if (x * x + y * y < 605) disk(339 + x, 66 + y, 1 + r(5), '#e8eac866')
  }
  for (let i = 0; i < 24; i++) {
    const x = r(540) - 30,
      y = 34 + r(97)
    if (Math.abs(x - 340) < 65 && y < 85) continue
    for (let j = 0; j < 19; j++) {
      let dx = r(70)
      rect(x + dx, y - Math.floor(Math.sin(dx / 22) * r(8)), r(48) + 5, 1 + r(3), '#759bc323')
    }
  }
  // Each crest branches into alternating snow faces and shadowed gullies.
  function peak(x, y, w, base, lit, snow) {
    let a = 0,
      b = 0,
      s = 0
    for (let i = 0; i < 195 - y; i++) {
      a += r(3) - 1
      b += r(3) - 1
      s += r(3) - 1
      let l = Math.floor(x - i * w + a),
        u = Math.floor(x + i * w + b),
        m = x + s + Math.floor(i * 0.27)
      rect(l, y + i, u - l + 1, 1, base)
      if (m < u) rect(m, y + i, u - m, 1, lit)
      if (i < 38) {
        let start = i < 12 ? l : Math.min(m - 1, l + r(15))
        for (let k = start; k < u; k++) {
          let h = 13 + 6 * Math.sin(k * 0.42 + i * 0.46) + r(6) + (k >= m ? 10 : 0)
          if (i < h) rect(k, y + i, 1, 1, k >= m ? snow : lit)
        }
      }
      if (i % 3 === 0) line(m, y + i, m + r(20), y + i + 14, base)
    }
  }
  for (let x = 0; x < 520; x += 40) peak(x, 97 + r(30), 1.15, '#347693', '#5095a9', '#b7d7cf')
  peak(238, 67, 1.16, '#214773', '#38749a', '#9ac7d5')
  peak(280, 95, 0.92, '#214773', '#38749a', '#9ac7d5')
  peak(421, 53, 1.05, '#1b4168', '#38749a', '#9ac7d5')
  function pine(x, y, h, color, hi = color) {
    let width = Math.max(1, Math.floor(h / 36))
    rect(x, y - h, width, h, color)
    for (let i = 2; i < h * 0.92; i += Math.max(2, Math.floor(h / 24))) {
      let w = Math.floor((i * 0.23 + 1) * (0.6 + rand() * 0.5))
      for (let j = -w; j <= w; j++) {
        let d = Math.floor(Math.abs(j) * 0.85) + r(1 + Math.floor(w / 4))
        rect(x + j, y - h + i + d, 1, Math.floor(h / 18) + r(3) + 1, color)
        if (j < 0 && rand() > 0.54) rect(x + j, y - h + i + d, 1, 2, hi)
      }
    }
  }
  for (let j = 0; j < 3; j++) {
    const col = ['#205073', '#163958', '#102640'][j]
    for (let x = 0; x < 480; x++) {
      let y = Math.floor(
        148 + 20 * j + 10 * Math.sin(x / 34 + j * 2) + 6 * Math.cos(x / 19) - Math.max(0, x - 390) * 0.48,
      )
      rect(x, y, 1, 207 - y, col)
      if (r(3) === 0) pine(x, y + 2, 6 + r(11 + j * 5), col)
    }
    gradient(125 + j * 18, 80 - j * 18, '#5295bb00', '#64b6c066')
  }
  function house(x, y, w, h, tower = false) {
    rect(x, y - h, w, h, '#132038')
    rect(x, y - h, Math.floor(w * 0.44), h, '#263956')
    for (let i = 0; i < w; i++) {
      const height = Math.floor((1 - Math.abs((i * 2) / w - 1)) * (tower ? 29 : w * 0.45))
      rect(x + i, y - h - height - 1, 1, height + 2, '#101d34')
      rect(x + i, y - h - height - 2, 1, 2, i < w / 2 ? '#3b5873' : '#55819b')
    }
    if (tower) {
      rect(x + 5, y - h - 38, 1, 10, '#122239')
      rect(x + 3, y - h - 36, 5, 1, '#122239')
    }
    for (let i = 2; i < w - 1; i += 5) {
      let v = y - h + 3 + r(2)
      rect(x + i, v, 2, tower ? 6 : 3, '#ffbd58')
      glow(x + i, v + 1, 8, '#ff903e85')
      if (i % 3 === 0) rect(x + i, v + 1, 1, 1, '#fff7b5')
    }
  }
  rect(0, 201, 480, 8, '#101d32')
  for (let i = 0; i < 20; i++) house(164 + r(270), 202, 9 + r(19), 6 + r(8))
  house(303, 201, 36, 19)
  house(301, 200, 11, 32, true)
  for (let i = 0; i < 40; i++) pine(179 + r(277), 207, 6 + r(18), '#0c1b31')
  gradient(208, 92, '#4590a4', '#1b4867', '#101731')
  for (let i = 0; i < 900; i++) {
    let x = r(480),
      y = 208 + r(65)
    rect(
      x,
      y,
      1 + r(13),
      1,
      Math.abs(x - 310) < r(16)
        ? '#ffca79aa'
        : Math.abs(x - 339) < r(28)
          ? '#aeebe6aa'
          : r(2)
            ? '#72cdda42'
            : '#091a3455',
    )
  }
  const dark = '#070f20'
  for (let x = 0; x < 480; x++) {
    let y = Math.floor(Math.min(192 + x * 0.27, 237 + Math.abs(x - 394) * 0.35, 361 - x * 0.32)) + r(4)
    rect(x, y, 1, 300 - y, dark)
    for (let i = 0; i < 5; i++) line(x, y + r(3), x - 3 + r(6), y - r(7), r(4) ? dark : '#254057')
    for (let i = 0; i < 4; i++) rect(x, y + r(23), 1 + r(5), 1, r(2) ? '#12223a' : '#0d192d')
  }
  for (let i = 0; i < 29; i++) pine(r(185), 249, 54 + r(111), dark, '#13233c')
  for (let x of [437, 459, 473, 490]) pine(x, 235, 100 + r(105), dark, '#193449')
  pine(0, 242, 258, dark, '#14243b')
  // Lone scavenger, shovel and red scarf in silhouette.
  const ink = '#080f1c',
    rim = '#ffe6a1'
  line(363, 229, 414, 169, ink, 4)
  line(362, 229, 414, 168, '#91a5a6')
  line(409, 175, 417, 165, ink, 10)
  line(410, 173, 417, 164, '#42586a', 5)
  line(410, 173, 417, 164, '#afc7c2')
  line(418, 164, 425, 166, '#afc7c2')
  line(384, 204, 377, 235, ink, 8)
  line(390, 205, 399, 234, ink, 8)
  line(382, 208, 375, 234, '#44546a', 2)
  rect(371, 235, 14, 4, ink)
  rect(397, 234, 12, 5, ink)
  for (let i = 0; i < 31; i++) {
    let l = 377 - Math.floor(i / 7),
      w = 20 + Math.floor(i / 4)
    rect(l, 184 + i, w, 1, ink)
    rect(l, 184 + i, 3, 1, '#975336')
    rect(l, 184 + i, 1, 1, rim)
  }
  disk(386, 176, 10, ink)
  rect(376, 173, 4, 8, '#bc7641')
  rect(376, 171, 2, 8, rim)
  line(377, 170, 382, 166, rim)
  rect(382, 166, 8, 1, rim)
  rect(373, 174, 5, 2, ink)
  rect(378, 168, 4, 6, ink)
  line(392, 190, 399, 199, '#172036', 6)
  line(399, 199, 390, 195, ink, 5)
  line(378, 189, 370, 203, '#4f3440', 6)
  line(377, 189, 369, 202, '#e39145', 2)
  line(369, 204, 364, 206, ink, 5)
  rect(375, 182, 22, 6, '#a8282d')
  rect(375, 182, 17, 2, '#ff7440')
  for (let i = 0; i < 40; i++) {
    let y = 183 + Math.floor(Math.sin(i / 6) * 3 - i / 4)
    rect(395 + i, y, 1, 6 - Math.floor(i / 9), '#b32829')
    rect(395 + i, y, 1, 1, '#ff5834')
  }
  // Lantern
  rect(362, 206, 1, 7, ink)
  rect(357, 212, 11, 14, ink)
  rect(359, 214, 7, 9, '#ff9335')
  rect(361, 215, 3, 7, '#fffeae')
  glow(362, 219, 35, '#ff732091')
  glow(362, 219, 12, '#ffca4585')
  rect(361, 216, 3, 5, '#fffacc')
  const shade = c.createLinearGradient(0, 0, 300, 0)
  shade.addColorStop(0, '#070e22bb')
  shade.addColorStop(0.55, '#07112899')
  shade.addColorStop(1, '#07112800')
  rect(0, 0, 480, 300, shade)
}

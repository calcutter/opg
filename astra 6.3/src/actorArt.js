// Pixel plates are painted once at native resolution and shared by every actor.
const ink = '#140f24'
const palette = {
  '#': ink,
  c: '#283048',
  n: '#424769',
  b: '#687393',
  l: '#9bb5c2',
  s: '#cddad3',
  w: '#fff9df',
  r: '#6b2435',
  R: '#ca3432',
  o: '#ff7040',
  k: '#532d2e',
  a: '#8f4b31',
  t: '#c4773e',
  g: '#f5ad39',
  y: '#ffdf7a',
  f: '#f3b081',
  h: '#ffe0a8',
  u: '#36d7ba',
  U: '#b6ffde',
  v: '#533261',
  V: '#86548a',
  j: '#315b64',
  J: '#528e8b',
}

export function createActorArt(scene) {
  if (scene.textures.exists('opg-shovel')) return
  function plate(key, width, height, paint) {
    const texture = scene.textures.createCanvas('opg-' + key, width, height)
    const ctx = texture.context
    function box(x, y, w, h, color) {
      ctx.fillStyle = palette[color] || color
      ctx.fillRect(x, y, w, h)
    }
    function pixels(x, y, rows, swap = {}) {
      rows.forEach((row, j) => {
        for (let i = 0; i < row.length; ++i) {
          const c = row[i]
          if (c !== '.') box(x + i, y + j, 1, 1, swap[c] || c)
        }
      })
    }
    paint(box, pixels, ctx)
    texture.refresh()
  }
  function icon(name, rows) {
    plate(name, 28, 20, (_, pixels) =>
      pixels(
        Math.floor((28 - Math.max(...rows.map((r) => r.length))) / 2),
        Math.floor((20 - rows.length) / 2),
        rows,
      ),
    )
  }
  icon('shovel', [
    '..................######....',
    '.................#swwwws##..',
    '.####............#lbllbbls#.',
    '#gyyg#############bsllssbl#.',
    '#a..tygggggggggggbbswwsssl#.',
    '#a..kaattttttaaacnbbllbbbl#.',
    '#tkak#############ncbbnnbl#.',
    '.###.............#bncccnl#..',
    '..................#######...',
  ])
  icon('handgun', [
    '........#......##...',
    '......###########...',
    '.....#swssssswwwl##.',
    '....#bbblbbbbbnnnc#.',
    '.....#ncccccccccc##.',
    '....#attt######.....',
    '....#aka##.c.#......',
    '...#ktak#####.......',
    '...#kaa#............',
    '..#kak#.............',
    '..#bbn#.............',
    '...###..............',
  ])
  icon('shotgun', [
    '........................##..',
    '.........###################',
    '...#######sswwssssllsslllnc#',
    '.##tygggtabbbncnnnccccccccc#',
    '#tgttaattacccc#attttata####.',
    '#akkaaa##k#.####kakakk#.....',
    '#aakk##..###....######......',
    '#kk##.......................',
    '.##.........................',
  ])
  icon('flashlight', [
    '.............#####..',
    '...........##lbbyw#.',
    '...########nccnnyw#.',
    '..#lbbglllbnbbbbyw#.',
    '..#ncctnccccccnnyw#.',
    '..#nccacccccccnnyw#.',
    '...########ccccnyw#.',
    '...........##nccyw#.',
    '.............#####..',
  ])
  icon('heart', [
    '..#####...#####..',
    '.#owwoo#.#oRRoR#.',
    '#owwoooo#oRRRRRR#',
    '#owoRRRRRRRRRRRR#',
    '#ooRRRRwwRRRRRRR#',
    '#oRRRRRwwRRRRRRr#',
    '.#RRRwwwwwwRRRr#.',
    '..#RRwwwwwwRRr#..',
    '...#RRRwwRRRr#...',
    '....#RRwwRRr#....',
    '.....#RRRRr#.....',
    '......#RRr#......',
    '.......#r#.......',
    '........#........',
  ])
  const skull = [
    '....#######....',
    '..##swwwwws##..',
    '.#swwwwwwwwsl#.',
    '.#wwwwwswsssl#.',
    '#swwwwwwwwwssl#',
    '#swscccwscccsl#',
    '#lsc###sc###cl#',
    '#ls#uU#s#Uu#bl#',
    '.#sb##s#s##bs#.',
    '.#sssl###lssl#.',
    '..##sssssls##..',
    '...#sw#s#wsl#..',
    '....#s#l#sl#...',
    '.....######....',
  ]
  icon('skull', skull)
  for (const frame of [-1, 0, 1]) {
    plate('hero' + frame, 25, 28, (box, pixels) => {
      function boot(x, y) {
        pixels(x, y, ['#####', '#cnb#', '#kka##', '#aata#', '######'])
      }
      boot(7, 21 + frame)
      boot(14, 21 - frame)
      pixels(2, 10, [
        '....###..............',
        '...#tat##########....',
        '..#taak#ttgggggyt#...',
        '..#yk##gggyygygggg#..',
        '..#t##yygggngggtyyg#.',
        '..#t#yggttgnggtatgg#.',
        '..#k#ggaatgyggtaatg#.',
        '..#k#takgtgnggta#nc#.',
        '...##nc#tggnggta#ka#.',
        '....#ak#kkgyykkk###..',
        '.....##tgtttttat#....',
        '......#tttatataa#....',
        '.......#########.....',
      ])
      pixels(0, 11 + frame, [
        '.......#######.',
        '.###.##RRooRRR#',
        '#oRR#oRRRRrr##.',
        '.#RRRRrr###....',
        '#Rrr###........',
        '.###...........',
      ])
      pixels(6, 0, [
        '.....#######.....',
        '...##nbbbnbc##...',
        '..#nnbbnbnbnnc#..',
        '.#bnnnnnnnnnccc#.',
        '.#ncncncncncncc#.',
        '.#cccccccccccccc#',
        '#nnbnbnbnnnnnnnc#',
        '#ncncncncncncncc#',
        '.#ccc###########.',
        '.#kak#ffhhfhfh#..',
        '.#afk#f##fff###..',
        '..#akaf##fff###..',
        '...#krafhhfffa#..',
        '..#oRRRooRRRRR#..',
        '...#RRRRRRRRr#...',
        '....#rrrRRrr#....',
        '.....#######.....',
      ])
    })
    for (const type of ['bone', 'swift', 'guard']) {
      const swift = type === 'swift',
        heavy = type === 'guard'
      plate(type + frame, 25, 28, (box, pixels) => {
        const swap = swift
          ? { u: 'R', U: 'y', v: 'r', V: 'R', s: '#f7d5a8' }
          : heavy
            ? { u: 'o', U: 'w', v: 'c', V: 'n' }
            : {}
        for (const side of [-1, 1]) {
          const x = 10 + side * 4
          pixels(x, 20 + frame * side, ['.###.', '#bl#.', '##s#.', '.#l##', '.#ss#', '..###'])
          pixels(x + side * 5, 13 + frame * side, [
            '.####',
            '#lss#',
            '#bl##',
            '.#s#.',
            '.#b##',
            '.##sl#',
            '.#ws##',
            '.###..',
          ])
        }
        pixels(
          4,
          11,
          [
            '..#############..',
            '.#VvvvslllssvVV#.',
            '#Vvv########vvvV#',
            '#vv#lswwwwsl#vvv#',
            '.#v#b##ls##b#vv#.',
            '..##lssswssl###..',
            '..#v###sl##bv#...',
            '..#v#llslll#v#...',
            '.#Vvv##bl##vvv#..',
            '.#vvVvvVVvvVvV#..',
            '.#v#v#vvv#vv#v#..',
            '..#.#.###.##.#...',
          ],
          swap,
        )
        if (swift)
          pixels(3, 0, [
            '.....########......',
            '...##RoooooRR##....',
            '..#RRRRRRRRRRRR#...',
            '.#RRrrrrrrrrrrrR#..',
            '#RR############rR#.',
            '#Rr#..........#rR#.',
            '#Rr#..........#rR#.',
            '#Rr#..........#rr#.',
            '#Rr#..........#rr#.',
            '#rr#..........#rr#.',
            '.#rr#........#rr#..',
            '..###........###...',
          ])
        pixels(5, swift ? 2 : 1, skull, swap)
        if (heavy)
          pixels(3, 0, [
            '......#######......',
            '....##llsggsb##....',
            '...#blbbnygnnbb#...',
            '..#lblbbngtnnccb#..',
            '..#bbnbbngtnnccc#..',
            '.#glblbltatblblbg#.',
            '.#tc#ccc#a#ccc#ca#.',
            '..#######a#######..',
            '........#t#........',
            '........#a#........',
            '.........#.........',
          ])
        const eyeY = swift ? 9 : 8
        for (const x of [9, 14]) {
          box(x - 1, eyeY - 1, 4, 3, swift ? '#ff260e66' : heavy ? '#ff8f2077' : '#26ffd577')
          box(x, eyeY - 1, 2, 2, swift ? 'o' : heavy ? 'g' : 'u')
          box(x, eyeY, 2, 1, swift || heavy ? 'y' : 'U')
        }
      })
    }
  }
  plate('crate', 21, 21, (box) => {
    box(0, 0, 21, 21, '#')
    for (let i = 1; i < 20; i += 4) {
      box(i, 1, 3, 18, 'a')
      box(i, 2, 1, 14, 't')
      box(i + 1, 3 + (i % 3), 1, 3, 'k')
      box(i, 14, 3, 5, 'k')
    }
    box(1, 1, 19, 3, 't')
    box(1, 1, 19, 1, 'y')
    for (const i of [1, 17]) {
      box(i, 4, 3, 16, 'a')
      box(i, 4, 1, 16, 't')
    }
    for (let i = 4; i <= 16; i++) {
      for (const x of [i, 20 - i]) {
        box(x - 1, i, 3, 4, 'k')
        box(x - 1, i, 3, 2, 't')
        box(x, i, 1, 1, 'g')
      }
    }
    box(2, 17, 17, 3, 'a')
    box(2, 17, 17, 1, 'g')
    for (const y of [1, 16])
      for (const x of [1, 16]) {
        box(x, y, 4, 4, 'c')
        box(x, y, 4, 1, 'l')
        box(x + 1, y + 1, 2, 2, 'b')
        box(x + 1, y + 1, 1, 1, 's')
      }
    box(9, 9, 3, 3, 'k')
    box(10, 9, 1, 2, 'y')
  })
  plate('shadow', 24, 10, (box) => {
    for (let y = 0; y < 10; y++) {
      const r = Math.round(12 * Math.sqrt(1 - ((y - 4.5) / 5) ** 2))
      box(12 - r, y, 2 * r, 1, '#080820')
    }
  })
  plate('hole', 24, 10, (box) => {
    for (let y = 0; y < 10; y++) {
      const r = Math.round(12 * Math.sqrt(1 - ((y - 4.5) / 5) ** 2))
      box(12 - r, y, 2 * r, 1, y > 6 ? 'a' : 'k')
      if (y < 7 && y > 0) box(14 - r, y, 2 * r - 4, 1, '#')
    }
    for (const [x, y] of [
      [2, 6],
      [10, 8],
      [6, 1],
      [16, 0],
      [20, 6],
    ])
      box(x, y, 2, 1, 't')
  })
  // Layered curved stroke for the shovel's sweep, widest at the cutting edge.
  plate('slash', 80, 80, (_, __, ctx) => {
    const curve = (r, width, color, start, end) => {
      ctx.fillStyle = color
      ctx.beginPath()
      for (let i = 0; i <= 150; i++) {
        const f = i <= 75 ? i / 75 : (150 - i) / 75
        const a = start + f * (end - start)
        const radius = i <= 75 ? r : r - width * f
        ctx.lineTo(Math.round(40 + Math.cos(a) * radius), Math.round(40 + Math.sin(a) * radius))
      }
      ctx.fill()
    }
    curve(37, 14, '#ffca5844', -2, 0)
    curve(37, 5, '#fff1ac', -1.85, 0)
    curve(38, 1.6, '#ffffff', -1.7, 0)
    curve(33, 1.6, '#ffab44', -1.2, 0)
    curve(39, 1, '#fffbd9', -1, -0.4)
  })
  plate('glint', 9, 9, (box) => {
    box(4, 0, 1, 9, 'y')
    box(0, 4, 9, 1, 'y')
    box(3, 3, 3, 3, 'w')
  })
  for (const [key, color] of [
    ['halo', '#ffc24d'],
    ['mist', '#41ffdd'],
    ['flash', '#ff644b'],
  ]) {
    plate(key, 64, 64, (_, __, ctx) => {
      const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
      grad.addColorStop(0, color)
      grad.addColorStop(0.45, color + '66')
      grad.addColorStop(1, color + '00')
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, 64, 64)
    })
  }
}

const TAU = 2 * Math.PI

function randomize(seed) {
    return () => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
        return seed / 4294967296
    }
}

function polygon(ctx, points, fill, stroke, width = 1) {
    ctx.beginPath()
    ctx.moveTo(points[0][0], points[0][1])
    for (const [x, y] of points.slice(1)) ctx.lineTo(x, y)
    ctx.closePath()
    if (fill) {
        ctx.fillStyle = fill
        ctx.fill()
    }
    if (stroke) {
        ctx.lineWidth = width
        ctx.strokeStyle = stroke
        ctx.stroke()
    }
}

function line(ctx, points, stroke, width = 1) {
    ctx.beginPath()
    ctx.moveTo(points[0][0], points[0][1])
    for (const [x, y] of points.slice(1)) ctx.lineTo(x, y)
    ctx.lineWidth = width
    ctx.strokeStyle = stroke
    ctx.stroke()
}

function oval(ctx, x, y, rx, ry, color) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.ellipse(x, y, rx, ry, 0, 0, TAU)
    ctx.fill()
}

function rect(ctx, x, y, w, h, color) {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
}

function makeTexture(scene, key, w, h, draw) {
    if (scene.textures.exists(key)) return
    const texture = scene.textures.createCanvas(key, w, h)
    const ctx = texture.getContext()
    ctx.imageSmoothingEnabled = false
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    draw(ctx, w, h)
    texture.refresh()
}

function ground(ctx, seed, palette) {
    const rng = randomize(seed)
    rect(ctx, 0, 0, 64, 64, palette[0])
    for (let i = 0; i < 24; i += 1) {
        const x = 5 + rng() * 54
        const y = 5 + rng() * 54
        const rx = (3 + rng() * 13) * Math.min(1, x / 14, (64 - x) / 14)
        const ry = (2 + rng() * 6) * Math.min(1, y / 8, (64 - y) / 8)
        oval(ctx, x, y, rx, ry, palette[1 + (i % 2)])
    }
    for (let i = 0; i < 76; i += 1) {
        const x = Math.floor(rng() * 64)
        const y = Math.floor(rng() * 64)
        rect(ctx, x, y, 1 + Math.floor(rng() * 3), 1, palette[3 + (i % 2)])
    }
    for (let i = 0; i < 4; i += 1) {
        const x = 5 + rng() * 52
        const y = 6 + rng() * 49
        line(ctx, [[x - 3, y - 2], [x, y + 1], [x + 2, y - 4]], palette[4], 1)
    }
}

const meadow = ['#2d4436', '#334b3a', '#2e4537', '#2b4134', '#38513f']
const pineFloor = ['#2d4436', '#293f35', '#263b32', '#233931', '#30473a']
const scree = ['#364641', '#3b4a44', '#364640', '#33423f', '#465750']

// A shared corner sample lets neighboring terrain tiles meet along the same contour.
const NW = [0, 0]
const NE = [64, 0]
const SE = [64, 64]
const SW = [0, 64]
const N = [32, 0]
const E = [64, 32]
const S = [32, 64]
const W = [0, 32]
const contours = [
    [], [[NW, N, W]], [[N, NE, E]], [[NW, NE, E, W]],
    [[E, SE, S]], [[NW, N, W], [E, SE, S]], [[N, NE, SE, S]], [[NW, NE, SE, S, W]],
    [[W, S, SW]], [[NW, N, S, SW]], [[N, NE, E], [W, S, SW]], [[NW, NE, E, S, SW]],
    [[W, E, SE, SW]], [[NW, N, E, SE, SW]], [[N, NE, SE, SW, W]], [[NW, NE, SE, SW]],
]
const borderVertices = new Set([N, E, S, W])

function surface(ctx, mask, wet) {
    const rng = randomize(22231 + mask)
    ground(ctx, 11 + mask, meadow)
    const bounds = contours[mask]
    for (const points of bounds) {
        for (let i = 0; i < points.length; i += 1) {
            const a = points[i]
            const b = points[(i + 1) % points.length]
            if (borderVertices.has(a) && borderVertices.has(b)) {
                line(ctx, [a, b], wet ? '#596459' : '#3e5042', 11)
                line(ctx, [a, b], wet ? '#84775f' : '#4e5746', 4.8)
            }
        }
        ctx.save()
        polygon(ctx, points, wet ? '#264a51' : '#555a49')
        ctx.clip()
        for (let i = 0; i < (wet ? 24 : 112); i += 1) {
            const x = Math.floor(rng() * 64)
            const y = Math.floor(rng() * 64)
            if (wet) {
                line(ctx, [[x, y], [x + 5 + rng() * 18, y]], ['#2b5359', '#315861', '#3c6666', '#28444d'][i % 4], i % 6 === 0 ? 2 : 1)
            } else {
                rect(ctx, x, y, i % 7 === 0 ? 4 : 2, i % 4 === 1 ? 2 : 1, ['#656655', '#4d5447', '#747164'][i % 3])
            }
        }
        ctx.restore()
    }
}

function cobbles(ctx, seed) {
    const rng = randomize(seed)
    rect(ctx, 0, 0, 64, 64, '#434b45')
    for (let y = -9; y < 66; y += 12) {
        for (let x = -11 + (y % 2 === 0 ? 6 : 0); x < 66; x += 16) {
            const ox = x + Math.floor(rng() * 3)
            const oy = y + Math.floor(rng() * 2)
            polygon(ctx, [[ox + 2, oy], [ox + 12, oy + 1], [ox + 15, oy + 4], [ox + 14, oy + 10], [ox + 3, oy + 10], [ox, oy + 6]],
                ['#585f54', '#515950', '#606456', '#4b554d'][Math.floor(rng() * 4)])
            line(ctx, [[ox + 3, oy + 1], [ox + 9, oy + 1]], '#656a59')
        }
    }
}

function terrain(ctx) {
    for (let index = 0; index < 50; index += 1) {
        ctx.save()
        ctx.translate((index % 8) * 64, Math.floor(index / 8) * 64)
        ctx.beginPath()
        ctx.rect(0, 0, 64, 64)
        ctx.clip()
        if (index < 14) {
            const palette = index < 6 ? pineFloor : index < 10 ? meadow : scree
            ground(ctx, 421 + index * 27, palette)
        } else if (index < 46) {
            surface(ctx, (index - 14) % 16, index >= 30)
        } else {
            cobbles(ctx, 99 + index)
        }
        ctx.restore()
    }
}

function house(ctx, w, h, variant) {
    const rng = randomize(82 + 12 * variant)
    const x1 = 19
    const x2 = w - 24
    const top = 14
    const ridge = h * 0.45
    const eave = h - 40
    const walls = h - 22
    const palettes = [
        ['#455d64', '#273c47', '#5f7777', '#3a5259'],
        ['#62706b', '#344b4c', '#819084', '#4b605d'],
        ['#65645d', '#404747', '#828075', '#505752'],
        ['#51626a', '#2e414f', '#6d7d83', '#394f5d'],
    ]
    const [roof, highRoof, edge, darkEdge] = palettes[variant % palettes.length]
    oval(ctx, w / 2 + 5, walls - 2, w * 0.46, h * 0.18, '#16272268')
    polygon(ctx, [[x1, top + 5], [x2 + 5, top + 8], [x2 + 17, eave + 14], [x2 + 2, walls + 6], [x1 + 7, walls + 6], [x1 - 9, eave + 12]], '#15231f87')
    polygon(ctx, [[x1, ridge], [x2 - 3, ridge], [x2 - 1, walls], [x1 + 2, walls]], '#675642', '#322f29', 3)
    rect(ctx, x1 + 3, eave + 4, x2 - x1 - 6, 8, '#403d34')
    for (let x = x1 + 12; x < x2 - 9; x += 15) {
        line(ctx, [[x, eave + 4], [x, walls]], '#4c483d', 2)
        line(ctx, [[x + 4, eave + 11], [x + 6, walls - 4]], '#77634a')
    }
    const door = w * (variant === 1 ? 0.64 : 0.46)
    rect(ctx, door - 9, eave + 2, 21, walls - eave + 2, '#302b28')
    rect(ctx, door - 6, eave + 5, 14, walls - eave - 5, '#796149')
    rect(ctx, door + 4, walls - 7, 2, 2, '#d29b61')
    rect(ctx, door - 13, walls, 28, 4, '#686756')
    for (const x of [x1 + 18, x2 - 30].filter(x => Math.abs(x - door) > 23)) {
        oval(ctx, x + 7, eave + 11, 17, 8, '#c78a4950')
        rect(ctx, x, eave + 5, 15, 10, '#382b24')
        rect(ctx, x + 2, eave + 6, 11, 6, '#dbab69')
        rect(ctx, x + 7, eave + 6, 2, 6, '#725238')
    }
    polygon(ctx, [[x1 + 8, top], [x2 - 8, top], [x2 + 8, ridge], [x1 - 8, ridge]], highRoof, '#212e31', 4)
    polygon(ctx, [[x1 - 8, ridge], [x2 + 8, ridge], [x2 - 1, eave], [x1, eave]], roof, '#212e31', 4)
    ctx.save()
    polygon(ctx, [[x1 + 8, top], [x2 - 8, top], [x2 + 8, ridge], [x2 - 1, eave], [x1, eave], [x1 - 8, ridge]])
    ctx.clip()
    for (let y = top + 6; y < eave; y += y < ridge ? 7 : 9) {
        line(ctx, [[x1 - 9, y], [x2 + 9, y]], y < ridge ? '#2b3d44' : darkEdge, 1.3)
        for (let x = x1 - (Math.floor(y) % 4) * 4; x < x2 + 10; x += 14 + rng() * 9) {
            const offset = (rng() - 0.5) * 4
            line(ctx, [[x, y - 7], [x + offset, y]], darkEdge, 1)
            if (rng() < 0.73) {
                line(ctx, [[x + 2, y - 1], [x + 4 + rng() * 11, y - 1]], y < ridge ? darkEdge : edge)
            }
        }
    }
    for (let i = 0; i < 28; i += 1) {
        oval(ctx, x1 + rng() * (x2 - x1), top + rng() * (eave - top), 2 + rng() * 4, 0.8 + rng() * 1.5, '#afac7c25')
    }
    ctx.restore()
    line(ctx, [[x1 - 8, ridge], [x2 + 8, ridge]], '#202c31', 7)
    line(ctx, [[x1 - 8, ridge - 2], [x2 + 8, ridge - 2]], edge, 3)
    line(ctx, [[x1 - 8, ridge + 3], [x1, eave], [x2 - 1, eave], [x2 + 8, ridge + 3]], '#a39374', 2)
    const cx = w * (variant === 1 ? 0.26 : 0.71)
    const cy = ridge - (variant === 0 ? 24 : 16)
    polygon(ctx, [[cx - 2, cy], [cx + 19, cy + 2], [cx + 27, cy + 20], [cx + 10, cy + 23]], '#111d216f')
    rect(ctx, cx, cy, 17, 18, '#817164')
    rect(ctx, cx + 11, cy, 6, 18, '#493e38')
    line(ctx, [[cx, cy + 11], [cx + 10, cy + 11]], '#64564d')
    rect(ctx, cx - 2, cy - 5, 21, 10, '#a18b74')
    rect(ctx, cx + 1, cy - 3, 15, 5, '#302c29')
}

function fir(ctx, w, h, variant) {
    const rng = randomize(998 + variant * 59)
    const cx = w * 0.47
    const cy = h * 0.44
    oval(ctx, cx + 10, cy + 17, w * 0.43, h * 0.34, '#11261f70')
    oval(ctx, cx, cy + 12, w * 0.43, h * 0.36, '#152a248a')
    const shades = [
        ['#203a32', '#2a483c', '#345549', '#426657', '#507665'],
        ['#1e3c35', '#285046', '#335c50', '#426c5b', '#527a67'],
        ['#2a3f33', '#344b3c', '#405b46', '#506d53', '#617b5d'],
    ][variant % 3]
    for (let ring = 0; ring < 5; ring += 1) {
        const radius = w * (0.44 - ring * 0.073)
        const rx = cx - ring * 1.7
        const ry = cy - ring * 2.1
        const points = []
        const rotation = rng() * 0.7
        for (let i = 0; i < 25; i += 1) {
            const angle = i / 25 * TAU + rotation
            const r = radius * (i % 2 === 0 ? 0.9 + rng() * 0.1 : 0.57 + rng() * 0.16)
            points.push([rx + Math.cos(angle) * r, ry + Math.sin(angle) * r * 0.91])
        }
        polygon(ctx, points, shades[ring], '#1a352a', ring < 2 ? 2 : 1)
        for (let i = 0; i < 14; i += 1) {
            const [x, y] = points[i + 10]
            const nx = rx + (x - rx) * (0.63 + rng() * 0.2)
            const ny = ry + (y - ry) * (0.63 + rng() * 0.2)
            line(ctx, [[nx, ny], [x, y]], ['#0f272733', '#172f2544', '#a4b38144'][i % 3])
        }
    }
    oval(ctx, cx - 8, cy - 9, 4, 3, '#729375')
}

function boulder(ctx, w, h, variant) {
    const rng = randomize(30 + variant)
    const x = w * 0.46
    const y = h * 0.43
    oval(ctx, x + w * 0.1, y + h * 0.2, w * 0.44, h * 0.28, '#192b267d')
    const pts = [[w * 0.1, h * 0.6], [w * 0.18, h * 0.33], [w * 0.35, h * 0.18], [w * 0.66, h * 0.12], [w * 0.82, h * 0.28], [w * 0.91, h * 0.53], [w * 0.77, h * 0.72], [w * 0.53, h * 0.83], [w * 0.29, h * 0.77]]
    polygon(ctx, pts, '#526463', '#2d4543', 2)
    polygon(ctx, [pts[3], pts[4], pts[5], [w * 0.67, h * 0.55], [w * 0.46, h * 0.48]], '#485b5d')
    polygon(ctx, [pts[0], pts[8], pts[7], pts[6], pts[5], [w * 0.67, h * 0.55], [w * 0.44, h * 0.65]], '#364e4c')
    polygon(ctx, [pts[0], pts[1], pts[2], pts[3], [w * 0.46, h * 0.48], [w * 0.29, h * 0.55]], '#637673')
    line(ctx, [pts[1], pts[2], pts[3]], '#89938c', 2)
    line(ctx, [[w * 0.22, h * 0.38], [w * 0.39, h * 0.33], [w * 0.4, h * 0.43], [w * 0.56, h * 0.48]], '#526361', 1.5)
    line(ctx, [[w * 0.68, h * 0.4], [w * 0.69, h * 0.48], [w * 0.61, h * 0.54]], '#829088', 1)
    for (let i = 0; i < 16; i += 1) {
        const bx = 0.21 * w + rng() * w * 0.5
        const by = 0.27 * h + rng() * h * 0.41
        oval(ctx, bx, by, w * (.012 + rng() * .034), h * .014, i % 3 ? '#73827488' : '#9eab7970')
    }
}

function shrub(ctx, w, h, variant) {
    const rng = randomize(219 + variant)
    oval(ctx, w * 0.52, h * 0.62, w * 0.42, h * 0.26, '#1a342a82')
    for (let i = 0; i < 26; i += 1) {
        const rx = 5 + rng() * 8
        const ry = 4 + rng() * 5
        const x = 13 + rng() * (w - 26)
        const y = 12 + rng() * (h - 24)
        const colors = variant === 1 ? ['#364d3a', '#486248', '#667455'] : ['#25443a', '#41614d', '#53765a']
        oval(ctx, x, y, rx, ry, colors[i % 3])
        line(ctx, [[x - rx * 0.58, y], [x - 2, y - ry * 0.54], [x + rx * 0.55, y - 2]], i % 4 === 0 ? '#819a70' : '#587a5d')
        if (variant === 1 && i % 6 === 0) oval(ctx, x + 1, y - 3, 2, 1.7, '#b99866')
    }
}

function weeds(ctx, w, h, seed) {
    const rng = randomize(seed)
    for (let i = 0; i < 43; i += 1) {
        const x = 8 + rng() * (w - 16)
        const y = 9 + rng() * (h - 16)
        const lean = (rng() - 0.5) * 9
        line(ctx, [[x, y], [x + lean / 3, y - 4], [x + lean, y - 4 - rng() * 5]], ['#45624a', '#596b4e', '#66755b', '#32493b'][i % 4])
        if (i % 9 === 0) oval(ctx, x + lean, y - 8, 1, 1, '#939261')
    }
}

function torch(ctx) {
    oval(ctx, 23, 46, 11, 7, '#172922b5')
    polygon(ctx, [[20, 45], [19, 20], [24, 19], [24, 45]], '#6c553e', '#2d3329', 2)
    polygon(ctx, [[14, 17], [30, 17], [27, 26], [17, 26]], '#4a4333', '#252b25', 2)
    line(ctx, [[16, 18], [29, 18]], '#cf9661', 2)
    oval(ctx, 21, 17, 12, 12, '#dc8a383b')
    polygon(ctx, [[13, 17], [18, 11], [16, 4], [22, 8], [24, 1], [30, 12], [28, 19], [20, 22]], '#e58944')
    polygon(ctx, [[18, 18], [20, 13], [24, 8], [27, 14], [25, 20]], '#ffd17c')
    oval(ctx, 23, 18, 3, 3, '#ffefb0')
}

function sign(ctx) {
    oval(ctx, 24, 47, 21, 6, '#192d25a4')
    polygon(ctx, [[19, 12], [23, 12], [24, 47], [19, 48]], '#81664b', '#2c382d', 2)
    polygon(ctx, [[4, 17], [34, 16], [42, 20], [32, 25], [4, 25]], '#8d7656', '#2b362c', 2)
    polygon(ctx, [[3, 31], [11, 27], [37, 28], [36, 35], [12, 36]], '#7d674d', '#2b362c', 2)
    line(ctx, [[8, 19], [28, 18]], '#ba9767')
    line(ctx, [[15, 30], [34, 30]], '#aa865d')
}

function fence(ctx, w, h) {
    oval(ctx, w * 0.5, h * 0.67, w * 0.49, h * 0.23, '#1d30269e')
    for (const y of [11, 21]) {
        polygon(ctx, [[5, y], [w - 6, y + 1], [w - 6, y + 6], [5, y + 5]], '#6f624e', '#2e382d', 1.5)
        line(ctx, [[6, y], [w - 6, y + 1]], '#9b825e', 1)
    }
    for (let x = 5; x < w; x += 26) {
        polygon(ctx, [[x, 31], [x, 8], [x + 4, 3], [x + 8, 7], [x + 8, 32]], '#857154', '#333b30', 1.5)
        line(ctx, [[x + 3, 10], [x + 3, 27]], '#a98d61')
    }
}

function supplyStack(ctx, w, h) {
    oval(ctx, w * 0.55, h * 0.65, w * 0.42, h * 0.23, '#1a3027ad')
    for (let i = 0; i < 5; i += 1) {
        const x = 10 + (i % 2) * 13
        const y = 13 + i * 6
        polygon(ctx, [[x, y], [x + 38, y + 4], [x + 39, y + 11], [x + 2, y + 8]], i % 2 ? '#867058' : '#71604a', '#3b392e', 1)
        oval(ctx, x + 38, y + 7, 4, 4, '#a98b61')
        oval(ctx, x + 39, y + 7, 2, 2, '#867352')
        line(ctx, [[x + 3, y + 3], [x + 34, y + 6]], '#a98b6166')
    }
}

function well(ctx, w, h) {
    const x = w / 2
    oval(ctx, x + 5, 59, 46, 25, '#26352c8a')
    oval(ctx, x, 54, 40, 24, '#464f48')
    oval(ctx, x, 46, 42, 25, '#a4a994')
    oval(ctx, x, 47, 32, 17, '#3d504a')
    oval(ctx, x, 51, 28, 13, '#1c383e')
    line(ctx, [[25, 52], [32, 55], [46, 56], [53, 54]], '#4b7172')
    for (let i = 0; i < 18; i += 1) {
        const a = TAU * i / 18
        line(ctx, [[x + 33 * Math.cos(a), 46 + 18 * Math.sin(a)], [x + 42 * Math.cos(a), 46 + 25 * Math.sin(a)]], '#6b746a', 2)
    }
    rect(ctx, 17, 20, 5, 41, '#806747')
    rect(ctx, w - 23, 20, 5, 41, '#6c553e')
    polygon(ctx, [[x - 37, 27], [x - 28, 7], [x + 25, 7], [x + 37, 28]], '#52676b', '#34484b', 2)
    for (const y of [12, 17, 23]) line(ctx, [[x - 28, y], [x + 26, y]], '#718587')
    line(ctx, [[x - 37, 28], [x + 37, 28]], '#a28e6e', 2)
}

function bridge(ctx, w, h) {
    oval(ctx, w * 0.5, h * 0.64, w * 0.49, h * 0.34, '#15282353')
    rect(ctx, 7, 11, w - 14, h - 23, '#544c3d')
    for (let x = 9; x < w - 8; x += 10) {
        rect(ctx, x, 12, 8, h - 25, x % 3 === 0 ? '#8f7757' : '#77624a')
        line(ctx, [[x + 1, 14], [x + 1, h - 15]], '#aa906d')
        line(ctx, [[x + 5, 16], [x + 6, h - 18]], '#655543')
    }
    for (const y of [7, h - 14]) {
        rect(ctx, 3, y, w - 6, 6, '#524838')
        rect(ctx, 3, y, w - 6, 2, '#a38662')
        for (let x = 8; x < w; x += 36) {
            oval(ctx, x, y + 3, 3.5, 4.5, '#a38d68')
        }
    }
}

function crate(ctx) {
    oval(ctx, 24, 27, 22, 17, '#172a22b8')
    polygon(ctx, [[5, 9], [40, 9], [44, 36], [39, 42], [8, 41], [3, 35]], '#735536', '#342e25', 2)
    polygon(ctx, [[5, 9], [40, 9], [40, 35], [5, 35]], '#a07549', '#5f4934', 2)
    for (const x of [10, 18, 27, 35]) {
        line(ctx, [[x, 10], [x, 33]], '#775839', 1.4)
        line(ctx, [[x + 2, 11], [x + 2, 28]], '#b68b5d')
    }
    line(ctx, [[7, 12], [38, 12]], '#dab37b', 2)
    line(ctx, [[7, 33], [37, 33]], '#bf9464', 2)
    line(ctx, [[7, 31], [37, 14]], '#6a4e35', 5)
    line(ctx, [[7, 29], [37, 12]], '#c59763', 2)
    for (const x of [8, 36]) {
        oval(ctx, x, 12, 1.5, 1.6, '#544233')
        oval(ctx, x, 32, 1.5, 1.6, '#4d3928')
    }
}

function survivor(ctx) {
    oval(ctx, 32, 34, 25, 19, '#111d1daf')
    oval(ctx, 26, 30, 15, 19, '#272e29')
    polygon(ctx, [[13, 18], [24, 10], [38, 13], [40, 21], [38, 44], [25, 51], [13, 43]], '#994e36', '#372925', 2.2)
    polygon(ctx, [[14, 18], [22, 13], [31, 14], [33, 24], [26, 27], [15, 24]], '#c1744d')
    polygon(ctx, [[12, 22], [20, 19], [24, 25], [24, 41], [18, 45], [11, 42]], '#525b4e', '#272f29', 1.5)
    line(ctx, [[13, 26], [21, 26], [21, 37], [15, 39]], '#9d9c77', 1.4)
    line(ctx, [[21, 14], [30, 24], [29, 42]], '#573d2c', 2.6)
    polygon(ctx, [[25, 13], [35, 9], [43, 13], [49, 21], [44, 24], [37, 20], [29, 22]], '#a55d40', '#482e27', 1.7)
    polygon(ctx, [[24, 44], [33, 43], [41, 40], [51, 43], [51, 47], [41, 52], [29, 53]], '#a65a3f', '#472e25', 1.8)
    oval(ctx, 49, 20, 5, 4.2, '#d0a77b')
    oval(ctx, 51, 45, 5, 4.2, '#c8a078')
    oval(ctx, 36, 32, 13, 13, '#362c29')
    oval(ctx, 38, 31, 11, 11, '#d0a378')
    oval(ctx, 35, 30, 10, 11, '#4f4a39')
    oval(ctx, 34, 28, 8, 8, '#75725a')
    line(ctx, [[28, 24], [32, 21], [41, 23], [43, 28]], '#b6ab7d', 1.5)
    line(ctx, [[42, 24], [46, 30], [45, 37]], '#ac805f', 1.6)
}

function enemy(ctx, bones) {
    oval(ctx, 32, 34, 24, 18, '#10221ca6')
    const color = bones ? '#c4c3a3' : '#8a9e74'
    const lighter = bones ? '#e2dcba' : '#a6b78b'
    const dark = bones ? '#746e58' : '#445f4e'
    polygon(ctx, [[14, 15], [27, 12], [37, 22], [36, 41], [28, 49], [13, 47], [8, 35]], bones ? '#615c4e' : '#495666', '#29342f', 2)
    for (const y of [16, 44]) {
        line(ctx, [[23, y], [35, y - 3], [47, y + 3], [55, y + 1]], '#27352d', 10)
        line(ctx, [[23, y], [35, y - 3], [47, y + 3], [55, y + 1]], dark, 8)
        line(ctx, [[26, y - 2], [35, y - 4], [46, y + 1], [55, y]], color, bones ? 3.5 : 5)
        line(ctx, [[51, y + 3], [57, y + 4]], lighter, 1.3)
    }
    if (bones) {
        line(ctx, [[13, 31], [33, 31]], color, 4)
        for (const x of [14, 19, 24, 29]) line(ctx, [[x - 2, 24], [x + 2, 31], [x - 2, 40]], color, 2.5)
    } else {
        polygon(ctx, [[10, 28], [19, 25], [25, 30], [21, 38], [12, 37]], '#69787c')
        line(ctx, [[13, 18], [18, 20], [20, 17], [26, 20]], '#82887b', 1.5)
        line(ctx, [[11, 40], [15, 44], [21, 44]], '#273e44', 2)
    }
    oval(ctx, 39, 33, 13, 13, '#25362d')
    oval(ctx, 39, 31, 11, 11, color)
    oval(ctx, 36, 28, 7, 7, lighter)
    if (bones) {
        rect(ctx, 46, 27, 5, 9, '#767058')
        for (const y of [28, 31, 34]) rect(ctx, 47, y, 4, 1, '#d2c5a1')
    } else {
        line(ctx, [[32, 25], [35, 28], [40, 27]], '#637854', 2.5)
        line(ctx, [[39, 35], [41, 38], [46, 37]], '#647957', 2)
    }
    for (const y of [27, 35]) {
        oval(ctx, 44, y, 3.3, 2.5, '#313d31')
        oval(ctx, 45, y, 1.45, 1.55, bones ? '#ffc98c' : '#e68d55')
    }
}

function pickup(ctx, key) {
    oval(ctx, 24, 31, 21, 10, '#172921aa')
    if (key === 'health') {
        polygon(ctx, [[10, 12], [35, 11], [39, 16], [38, 34], [11, 36], [8, 32]], '#cf7b63', '#4e3c37', 2)
        rect(ctx, 10, 13, 26, 16, '#bb634d')
        rect(ctx, 19, 15, 6, 15, '#f7e3af')
        rect(ctx, 14, 20, 16, 5, '#f7e3af')
    } else if (key === 'ammo') {
        rect(ctx, 9, 17, 30, 19, '#837455')
        rect(ctx, 10, 15, 28, 8, '#aba476')
        rect(ctx, 10, 31, 27, 4, '#625941')
        for (const x of [14, 22, 30]) {
            polygon(ctx, [[x, 28], [x, 15], [x + 2, 11], [x + 4, 15], [x + 4, 28]], '#dfa960', '#614a30', 1)
            line(ctx, [[x + 2, 16], [x + 2, 24]], '#ffdd89')
        }
    } else if (key === 'flashlight') {
        polygon(ctx, [[7, 18], [27, 18], [33, 12], [40, 12], [41, 33], [33, 33], [27, 27], [7, 27]], '#536c63', '#2d3833', 2)
        line(ctx, [[8, 19], [27, 19], [35, 14]], '#9bb29b', 2.3)
        rect(ctx, 37, 15, 5, 15, '#f3d79a')
        rect(ctx, 17, 21, 6, 3, '#bb975c')
    } else if (key === 'handgun') {
        polygon(ctx, [[10, 14], [40, 14], [40, 21], [24, 22], [21, 27], [17, 27], [15, 35], [7, 33], [12, 21]], '#727f7c', '#292f2d', 1.9)
        line(ctx, [[12, 15], [39, 15]], '#acbab0', 1.5)
        line(ctx, [[12, 25], [10, 32]], '#927753', 5)
        line(ctx, [[21, 22], [19, 26], [16, 26]], '#4c5952', 2)
    } else {
        polygon(ctx, [[4, 27], [13, 22], [18, 19], [45, 19], [45, 25], [25, 25], [15, 28], [5, 35]], '#7b847c', '#29342e', 1.7)
        line(ctx, [[19, 20], [45, 20]], '#b7bfb0', 1.2)
        line(ctx, [[6, 31], [15, 26], [18, 23]], '#a4774e', 4)
        line(ctx, [[27, 24], [35, 24]], '#be9264', 3)
    }
}

export function createArt(scene) {
    makeTexture(scene, 'village-terrain', 512, 448, terrain)
    makeTexture(scene, 'survivor', 64, 64, survivor)
    makeTexture(scene, 'zombie', 64, 64, ctx => enemy(ctx, false))
    makeTexture(scene, 'skeleton', 64, 64, ctx => enemy(ctx, true))
    makeTexture(scene, 'crate', 48, 48, crate)
    for (const key of ['handgun', 'shotgun', 'flashlight', 'ammo', 'health']) {
        makeTexture(scene, key, 48, 48, ctx => pickup(ctx, key))
    }
    makeTexture(scene, 'particle', 8, 8, ctx => {
        polygon(ctx, [[0, 3], [3, 0], [7, 2], [7, 6], [4, 8], [1, 6]], '#ffffff')
    })
    for (const [i, [w, h]] of [[220, 174], [178, 155], [145, 138], [248, 168]].entries()) {
        makeTexture(scene, 'village-house-' + i, w, h, (ctx, w, h) => house(ctx, w, h, i))
    }
    for (const [i, [w, h]] of [[118, 126], [143, 152], [94, 105], [129, 136]].entries()) {
        makeTexture(scene, 'village-fir-' + i, w, h, (ctx, w, h) => fir(ctx, w, h, i))
    }
    for (const [i, [w, h]] of [[80, 65], [128, 102], [67, 56], [164, 135]].entries()) {
        makeTexture(scene, 'village-rock-' + i, w, h, (ctx, w, h) => boulder(ctx, w, h, i))
    }
    makeTexture(scene, 'village-shrub-0', 63, 49, (ctx, w, h) => shrub(ctx, w, h, 0))
    makeTexture(scene, 'village-shrub-1', 67, 52, (ctx, w, h) => shrub(ctx, w, h, 1))
    makeTexture(scene, 'village-weeds-0', 76, 68, (ctx, w, h) => weeds(ctx, w, h, 19))
    makeTexture(scene, 'village-weeds-1', 76, 68, (ctx, w, h) => weeds(ctx, w, h, 63))
    makeTexture(scene, 'village-torch', 44, 54, torch)
    makeTexture(scene, 'village-sign', 50, 58, sign)
    makeTexture(scene, 'village-fence', 114, 36, fence)
    makeTexture(scene, 'village-logs', 70, 53, supplyStack)
    makeTexture(scene, 'village-well', 102, 91, well)
    makeTexture(scene, 'village-bridge', 208, 86, bridge)
}

import Phaser from 'phaser'
import { createArt } from './world/art.js'

export { createArt }

const TILE = 64
const WIDTH = 4800
const HEIGHT = 3200
const COLUMNS = WIDTH / TILE
const ROWS = HEIGHT / TILE

function segmentDistanceSquared(x, y, a, b) {
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const t = Phaser.Math.Clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy), 0, 1)
    return (x - a[0] - dx * t) ** 2 + (y - a[1] - dy * t) ** 2
}

function getLayout(random) {
    const spawn = {
        x: 2400 + random.between(-1, 1) * 128,
        y: 1600 + random.between(-1, 1) * 64,
    }
    const { x, y } = spawn
    const creek = yCoord => x + 611 + Math.sin(yCoord / 310 + 0.8) * 82 + Math.cos(yCoord / 760) * 90
    const west = [x - 1030, y - 68 + random.between(-1, 1) * 64]
    const north = [x - 220 + random.between(-1, 1) * 64, y - 888]
    const south = [x + 160 + random.between(-1, 1) * 64, y + 852]
    const east = [x + 1320, y + 150 + random.between(-1, 1) * 64]
    const bridgeNorth = y - 713
    const bridgeSouth = y + 677
    const roadPaths = [
        [[170, west[1] + 156], west, [x - 445, y - 23], [x, y]],
        [[x, y], [x + 330, y + 16], [creek(y) + 160, y], east, [WIDTH - 230, east[1] + 140]],
        [[north[0] - 250, 168], north, [x + 5, y - 390], [x, y]],
        [[x, y], [x - 35, y + 395], south, [south[0] - 158, HEIGHT - 180]],
        [north, [x + 260, bridgeNorth + 11], [creek(bridgeNorth) + 188, bridgeNorth], [east[0] - 82, east[1] - 485], east],
        [south, [creek(bridgeSouth) - 145, bridgeSouth], [creek(bridgeSouth) + 155, bridgeSouth], east],
        [west, [west[0] + 56, y - 580], north],
        [west, [west[0] + 70, y + 510], south],
    ]
    const roadSegments = roadPaths.flatMap(path => path.slice(1).map((point, i) => [path[i], point]))
    const isPlaza = (px, py) => Math.abs(px - x) < 173 && Math.abs(py - y) < 173
    const isRoad = (px, py, pad = 0) => {
        const halfWidth = 50 + 7 * Math.sin(px / 40 + py / 35) + pad
        return roadSegments.some(([a, b]) => segmentDistanceSquared(px, py, a, b) < halfWidth ** 2)
    }
    const inCreek = (px, py, pad = 0) => Math.abs(px - creek(py)) < 50 + 11 * Math.sin(py / 176) + pad

    return { spawn, west, north, south, east, creek, isPlaza, isRoad, inCreek, bridgeRows: [y, bridgeNorth, bridgeSouth] }
}

function makeTerrain(scene, layout, random) {
    const corners = [[0, 0], [TILE, 0], [TILE, TILE], [0, TILE]]
    const tileFor = (col, row) => {
        const left = col * TILE
        const top = row * TILE
        const x = left + TILE / 2
        const y = top + TILE / 2
        if (layout.isPlaza(x, y)) return 46 + random.between(0, 3)
        let waterMask = 0
        let roadMask = 0
        for (const [i, [dx, dy]] of corners.entries()) {
            if (layout.inCreek(left + dx, top + dy, 9)) waterMask |= 1 << i
            if (layout.isRoad(left + dx, top + dy, 7)) roadMask |= 1 << i
        }
        if (waterMask) return 30 + waterMask
        if (roadMask) return 14 + roadMask
        const edge = Math.min(x, y, WIDTH - x, HEIGHT - y)
        if (edge + 75 * Math.sin(x / 200 + y / 100) < 295) return random.between(10, 13)
        if (layout.isRoad(x, y, 115) || layout.inCreek(x, y, 90)) return random.between(6, 9)
        return random.between(0, 5)
    }
    const data = Array.from({ length: ROWS }, (_, row) =>
        Array.from({ length: COLUMNS }, (_, col) => tileFor(col, row)))
    const map = scene.make.tilemap({ data, tileWidth: TILE, tileHeight: TILE })
    const tiles = map.addTilesetImage('village-terrain', 'village-terrain', TILE, TILE, 0, 0, 0)
    return map.createLayer(0, tiles, 0, 0).setDepth(-20)
}

export function makeWorld(scene, seed = Date.now()) {
    createArt(scene)
    const random = new Phaser.Math.RandomDataGenerator([String(seed)])
    const layout = getLayout(random)
    const ground = makeTerrain(scene, layout, random)
    const solids = scene.physics.add.staticGroup()
    const crates = scene.physics.add.staticGroup()
    const torches = []
    const reserved = []
    const { x, y } = layout.spawn

    const occupy = (x, y, radius) => reserved.push({ x, y, radius })
    const isFree = (x, y, radius) => reserved.every(point =>
        (point.x - x) ** 2 + (point.y - y) ** 2 > (point.radius + radius) ** 2)
    const addProp = (x, y, key, depth = 1) => scene.add.image(x, y, 'village-' + key).setDepth(depth)
    const blocker = (x, y, w, h) => {
        const zone = scene.add.zone(x, y, w, h)
        scene.physics.add.existing(zone, true)
        solids.add(zone)
    }
    const addTorch = (x, y, radius = 165) => {
        addProp(x, y - 9, 'torch', 2)
        torches.push({ x: x + 1, y: y - 23, radius })
        occupy(x, y, 19)
    }
    const addCrate = (x, y, loot) => {
        const crate = crates.create(x, y, 'crate').setDepth(2)
        crate.body.setSize(38, 36, true)
        crate.hp = 34
        crate.loot = loot
        occupy(x, y, 26)
    }
    const addHouse = (x, y, variant) => {
        const image = addProp(x, y, 'house-' + variant)
        blocker(x - 2, y + 5, image.width - 47, image.height - 45)
        occupy(x, y, image.width * 0.46)
    }

    occupy(x, y, 100)
    const square = scene.add.graphics().setDepth(-18)
    square.lineStyle(3, 0x828779, 0.45).strokeRoundedRect(x - 138, y - 132, 276, 264, 28)
    square.lineStyle(1, 0x8e9a87, 0.55).strokeRoundedRect(x - 147, y - 141, 294, 282, 32)
    square.lineStyle(2, 0x92977e, 0.38).strokeCircle(x, y, 59)
    square.lineStyle(1, 0xa0a38a, 0.42).strokeCircle(x, y, 47)
    square.lineStyle(1, 0xa3a48a, 0.35)
    for (let i = 0; i < 8; i += 1) {
        const angle = i * Math.PI / 4
        const dx = Math.cos(angle)
        const dy = Math.sin(angle)
        square.lineBetween(x + 52 * dx, y + 52 * dy, x + 75 * dx, y + 75 * dy)
    }
    square.fillStyle(0xaaa68b, 0.16).fillPoints([
        { x, y: y - 43 }, { x: x + 11, y: y - 11 }, { x: x + 43, y },
        { x: x + 11, y: y + 11 }, { x, y: y + 43 }, { x: x - 11, y: y + 11 },
        { x: x - 43, y }, { x: x - 11, y: y - 11 },
    ], true)

    addProp(x + 90, y - 92, 'well', 2)
    blocker(x + 90, y - 79, 65, 42)
    occupy(x + 90, y - 92, 52)
    addProp(x - 145, y + 38, 'sign', 2)
    for (const [offsetX, offsetY] of [[-134, -134], [143, 130], [304, -81], [-340, 94], [-38, 306], [69, -301]]) {
        addTorch(x + offsetX, y + offsetY, 190)
    }
    for (const [offsetX, offsetY, variant] of [
        [-260, -175, 0], [238, -245, 1], [390, 130, 2], [-244, 238, 3],
        [250, 274, 0], [-460, -205, 2], [-455, 226, 1], [410, -353, 2], [131, -435, 3],
    ]) addHouse(x + offsetX + random.between(-16, 16), y + offsetY + random.between(-13, 13), variant)
    for (const [offsetX, offsetY] of [[-370, -286], [392, 216], [-289, 337], [246, -343]]) {
        const image = addProp(x + offsetX, y + offsetY, 'fence')
        blocker(image.x, image.y + 2, 103, 15)
        occupy(image.x, image.y, 47)
    }
    for (const [offsetX, offsetY] of [[-490, 334], [103, -234], [248, 373]]) {
        const image = addProp(x + offsetX, y + offsetY, 'logs')
        blocker(image.x, image.y + 4, 51, 21)
        occupy(image.x, image.y, 25)
    }
    for (const [offsetX, offsetY, loot] of [
        [-173, 45, 'handgun'], [285, 31, 'shotgun'], [143, 163, 'flashlight'], [-320, -81, 'ammo'],
        [-76, -233, 'health'], [77, 214, 'ammo'], [366, -123, 'health'],
    ]) addCrate(x + offsetX, y + offsetY, loot)

    for (const bridgeY of layout.bridgeRows) {
        const bridgeX = layout.creek(bridgeY)
        addProp(bridgeX, bridgeY, 'bridge', -2)
        occupy(bridgeX, bridgeY, 103)
        addTorch(bridgeX - 110, bridgeY - 36, 155)
        addTorch(bridgeX + 110, bridgeY + 39, 155)
    }

    const districtCrates = ['ammo', 'health', 'ammo', 'handgun', 'shotgun', 'ammo', 'health', 'flashlight']
    for (const [dx, dy] of [layout.north, layout.west, layout.east, layout.south]) {
        addTorch(dx + 45, dy - 72, 182)
        addTorch(dx - 78, dy + 75, 182)
        addProp(dx + 93, dy + 45, 'sign', 2)
        for (const [ox, oy] of [[-171, -136], [152, -122], [-187, 140], [172, 148]]) {
            const px = dx + ox + random.between(-35, 35)
            const py = dy + oy + random.between(-25, 25)
            if (isFree(px, py, 95) && !layout.inCreek(px, py, 93)) {
                addHouse(px, py, random.between(0, 3))
            }
        }
        for (const loot of districtCrates) {
            for (let attempt = 0; attempt < 18; attempt += 1) {
                const px = dx + random.between(-325, 325)
                const py = dy + random.between(-238, 238)
                if (!isFree(px, py, 35) || layout.inCreek(px, py, 65)) continue
                addCrate(px, py, loot)
                break
            }
        }
    }

    for (let i = 0; i < 18; i += 1) {
        const px = random.between(160, WIDTH - 160)
        const py = random.between(180, HEIGHT - 160)
        if (isFree(px, py, 130) && layout.isRoad(px, py, 33) && !layout.inCreek(px, py, 90)) {
            addTorch(px, py, 155)
        }
    }

    for (let i = 0; i < 35; i += 1) {
        const px = random.between(122, WIDTH - 122)
        const py = random.between(126, HEIGHT - 120)
        if (isFree(px, py, 43) && !layout.inCreek(px, py, 46)) {
            addCrate(px, py, random.pick(['ammo', 'ammo', 'health', 'ammo', 'handgun']))
        }
    }

    for (let row = 0; row < 22; row += 1) {
        for (let col = 0; col < 34; col += 1) {
            const px = 71 + col * 140 + random.between(-46, 46)
            const py = 70 + row * 145 + random.between(-46, 46)
            if (layout.isRoad(px, py, 50) || layout.inCreek(px, py, 53) || !isFree(px, py, 48)) continue
            if (random.frac() > 0.67) continue
            const edge = Math.min(px, py, WIDTH - px, HEIGHT - py)
            const rocky = random.frac() < (edge < 330 ? 0.63 : 0.19)
            const variant = random.between(0, 3)
            const image = addProp(px, py, (rocky ? 'rock-' : 'fir-') + variant)
            if (rocky) {
                blocker(px - 3, py + 4, image.width * 0.65, image.height * 0.53)
            } else {
                blocker(px - 3, py + 1, image.width * 0.53, image.height * 0.48)
            }
            occupy(px, py, image.width * 0.38)
        }
    }

    for (let i = 0; i < 485; i += 1) {
        const px = random.between(35, WIDTH - 35)
        const py = random.between(35, HEIGHT - 35)
        if (layout.isPlaza(px, py) || !isFree(px, py, 18) || layout.inCreek(px, py, 8)) continue
        const type = layout.isRoad(px, py, 16) || random.frac() < 0.62 ? 'weeds-' : 'shrub-'
        const plant = addProp(px, py, type + random.between(0, 1), -4)
        plant.setRotation(random.realInRange(-Math.PI, Math.PI)).setScale(random.realInRange(0.44, 1.05))
    }

    return { width: WIDTH, height: HEIGHT, spawn: layout.spawn, solids, crates, torches, ground, random, seed }
}

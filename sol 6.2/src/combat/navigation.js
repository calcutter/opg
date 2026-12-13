const CELL = 40
const BLOCKED = 1
const ORTHOGONAL = [[1, 0], [0, 1], [-1, 0], [0, -1]]
const DIAGONAL = [[1, 1], [-1, 1], [-1, -1], [1, -1]]

export class Navigation {
    constructor(world) {
        this.columns = Math.ceil(world.width / CELL)
        this.rows = Math.ceil(world.height / CELL)
        this.blocked = new Uint8Array(this.columns * this.rows)
        this.distance = new Int16Array(this.blocked.length)
        this.queue = new Int32Array(this.blocked.length)
        this.distance.fill(-1)
        this.target = -1

        for (const object of world.solids.getChildren()) this.markBody(object.body)
    }

    markBody(body) {
        const padding = 9
        for (let row = Math.max(0, Math.ceil((body.top - padding) / CELL - 0.5)); row < this.rows && (row + 0.5) * CELL <= body.bottom + padding; row++) {
            for (let col = Math.max(0, Math.ceil((body.left - padding) / CELL - 0.5)); col < this.columns && (col + 0.5) * CELL <= body.right + padding; col++) {
                this.blocked[col + row * this.columns] = BLOCKED
            }
        }
    }

    index(x, y) {
        const col = Math.floor(x / CELL)
        const row = Math.floor(y / CELL)
        return col >= 0 && col < this.columns && row >= 0 && row < this.rows ? col + row * this.columns : -1
    }

    canSpawn(x, y) {
        const cell = this.index(x, y)
        return cell >= 0 && this.distance[cell] >= 0
    }

    update(x, y) {
        let start = this.index(x, y)
        if (start < 0) return
        if (this.blocked[start]) {
            let nearest = -1
            let nearestSquared = Infinity
            for (let row = -2; row <= 2; row++) {
                for (let col = -2; col <= 2; col++) {
                    const testX = x + col * CELL
                    const testY = y + row * CELL
                    const cell = this.index(testX, testY)
                    if (cell < 0 || this.blocked[cell]) continue
                    const squared = (x - this.centerX(cell)) ** 2 + (y - this.centerY(cell)) ** 2
                    if (squared >= nearestSquared) continue
                    nearest = cell
                    nearestSquared = squared
                }
            }
            start = nearest
        }
        if (start < 0 || start === this.target) return

        const { queue, distance, blocked, columns, rows } = this
        this.target = start
        distance.fill(-1)
        queue[0] = start
        distance[start] = 0
        let end = 1
        for (let current = 0; current < end; current++) {
            const cell = queue[current]
            const col = cell % columns
            const row = (cell / columns) | 0
            const depth = distance[cell] + 1
            for (const [offsetX, offsetY] of ORTHOGONAL) {
                const nextCol = col + offsetX
                const nextRow = row + offsetY
                if (nextCol < 0 || nextCol >= columns || nextRow < 0 || nextRow >= rows) continue
                const next = nextCol + nextRow * columns
                if (blocked[next] || distance[next] >= 0) continue
                distance[next] = depth
                queue[end++] = next
            }
        }
    }

    centerX(cell) {
        return (cell % this.columns + 0.5) * CELL
    }

    centerY(cell) {
        return (((cell / this.columns) | 0) + 0.5) * CELL
    }

    direct(x, y, targetX, targetY) {
        const steps = Math.ceil(Math.hypot(targetX - x, targetY - y) / (CELL * 0.55))
        for (let i = 1; i < steps; i++) {
            const cell = this.index(x + (targetX - x) * i / steps, y + (targetY - y) * i / steps)
            if (cell < 0 || this.blocked[cell]) return false
        }
        return true
    }

    direction(x, y, targetX, targetY) {
        const cell = this.index(x, y)
        if (cell < 0 || this.distance[cell] === 0 || this.direct(x, y, targetX, targetY)) return -1
        let best = -1
        let bestCost = this.distance[cell] < 0 ? Infinity : this.distance[cell]

        for (const [offsetX, offsetY] of ORTHOGONAL) {
            const next = this.index(x + offsetX * CELL, y + offsetY * CELL)
            const cost = this.distance[next]
            if (cost >= 0 && cost < bestCost) {
                best = next
                bestCost = cost
            }
        }

        for (const [offsetX, offsetY] of DIAGONAL) {
            const next = this.index(x + offsetX * CELL, y + offsetY * CELL)
            const cost = this.distance[next]
            if (cost < 0 || !Number.isFinite(cost) || cost >= bestCost) continue
            const horizontal = this.index(x + offsetX * CELL, y)
            const vertical = this.index(x, y + offsetY * CELL)
            if (this.blocked[horizontal] || this.blocked[vertical]) continue
            best = next
            bestCost = cost
        }
        return best
    }
}

export function rayCircle(x, y, dx, dy, radius) {
    const projected = x * dx + y * dy
    const discriminant = radius * radius - (x * x + y * y - projected * projected)
    if (discriminant < 0) return Infinity
    const separation = Math.sqrt(discriminant)
    return projected + separation >= 0 ? Math.max(0, projected - separation) : Infinity
}

export function rayBody(x, y, dx, dy, body, range) {
    let from = 0
    let to = range
    for (const [origin, direction, min, max] of [[x, dx, body.left, body.right], [y, dy, body.top, body.bottom]]) {
        if (Math.abs(direction) < 1e-6) {
            if (origin < min || origin > max) return Infinity
            continue
        }
        const a = (min - origin) / direction
        const b = (max - origin) / direction
        from = Math.max(from, Math.min(a, b))
        to = Math.min(to, Math.max(a, b))
        if (from > to) return Infinity
    }
    return from
}

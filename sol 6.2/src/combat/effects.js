const PALETTES = {
    dirt: [0x816348, 0xb89467, 0x463729, 0xd2a676],
    wood: [0xc9965a, 0xe2bb7c, 0x8f5d3d, 0x553833],
    zombie: [0xd96a53, 0x9d4c47, 0x68323a],
    skeleton: [0xffffd2, 0xb7b79f, 0xd7c18f],
    metal: [0xffe7ba, 0xffa850, 0xe7ca8a],
    glow: [0xffe8aa, 0xe6a968, 0xfaf4c8],
}

const SHOVEL_SWING_MS = 235
const PICKUP_COLORS = { handgun: 0xe5bb74, shotgun: 0xe5bb74, flashlight: 0xffeeba, ammo: 0xd6bf80, health: 0xf48978 }

export class CombatEffects {
    constructor(scene, random) {
        this.random = random
        this.ground = scene.add.graphics().setDepth(2)
        this.ink = scene.add.graphics().setDepth(5)
        this.particles = []
        this.tracers = []
        this.swing = null
        this.flash = null
    }

    spray(kind, x, y, count, speed, angle = 0, spread = Math.PI * 2) {
        const palette = PALETTES[kind]
        for (let index = 0; index < count && this.particles.length < 450; index++) {
            const heading = angle + this.random.realInRange(-spread / 2, spread / 2)
            const launch = speed * this.random.realInRange(0.25, 1)
            const life = this.random.integerInRange(160, 490)
            this.particles.push({
                color: this.random.pick(palette),
                x: x + this.random.realInRange(-4, 4),
                y: y + this.random.realInRange(-4, 4),
                vx: Math.cos(heading) * launch,
                vy: Math.sin(heading) * launch,
                size: this.random.realInRange(1.3, 4.4),
                age: 0,
                life,
                bright: kind === 'metal' || kind === 'glow',
            })
        }
    }

    trace(x, y, endX, endY, width) {
        this.tracers.push({ x, y, endX, endY, width, age: 0 })
    }

    shovel(angle, elapsed) {
        this.swing = { angle, start: elapsed }
    }

    muzzle(x, y, angle, weapon, elapsed) {
        this.flash = { x, y, angle, start: elapsed, size: weapon === 'shotgun' ? 27 : 16 }
        this.spray('metal', x, y, weapon === 'shotgun' ? 16 : 5, 185, angle, 0.72)
        this.spray('dirt', x, y, weapon === 'shotgun' ? 9 : 4, 47, angle, 1.2)
    }

    draw(delta, elapsed, combat) {
        this.ground.clear()
        this.ink.clear()
        this.drawEruptions(elapsed, combat.graves)
        this.drawPickupMarkers(elapsed, combat.pickups)

        for (let i = this.particles.length - 1; i >= 0; i--) {
            const particle = this.particles[i]
            particle.age += delta
            if (particle.age >= particle.life) {
                this.particles.splice(i, 1)
                continue
            }
            const fade = 1 - particle.age / particle.life
            const pulsing = particle.size * (0.5 + fade / 2)
            particle.x += particle.vx * delta / 1000 * fade
            particle.y += particle.vy * delta / 1000 * fade
            this.ink.fillStyle(particle.color, fade)
            if (particle.bright) {
                this.ink.fillCircle(particle.x, particle.y, pulsing)
            } else {
                this.ink.fillRect(particle.x, particle.y, pulsing * 1.3, pulsing)
            }
        }
        for (let i = this.tracers.length - 1; i >= 0; i--) {
            const tracer = this.tracers[i]
            tracer.age += delta
            if (tracer.age >= 95) {
                this.tracers.splice(i, 1)
                continue
            }
            const fade = 1 - tracer.age / 95
            this.ink.lineStyle(tracer.width + 5, 0xe6a454, fade * 0.24)
            this.ink.lineBetween(tracer.x, tracer.y, tracer.endX, tracer.endY)
            this.ink.lineStyle(tracer.width, 0xffeac3, fade)
            this.ink.lineBetween(tracer.x, tracer.y, tracer.endX, tracer.endY)
        }

        this.drawWeapon(combat.player, combat.aimAngle, combat.weapon, elapsed)
        this.drawMuzzle(elapsed)
    }

    drawEruptions(elapsed, graves) {
        for (const grave of graves) {
            const progress = Math.max(0, 1 - (grave.readyAt - elapsed) / grave.delay)
            const radius = 13 + 22 * progress
            this.ground.fillStyle(0x211b20, 0.66)
            this.ground.fillEllipse(grave.x, grave.y, 2 * radius, radius * 1.45)
            this.ground.lineStyle(1, 0xd89764, 0.30 + progress * 0.45)
            this.ground.strokeEllipse(grave.x, grave.y, 2 * radius, radius * 1.45)
            this.ground.lineStyle(2, 0xe9ae79, 0.42 + progress * 0.42)
            for (let ray = 0; ray < 5; ray++) {
                const angle = grave.angle + ray * Math.PI * 0.4
                const x = Math.cos(angle) * radius
                const y = Math.sin(angle) * radius * 0.73
                this.ground.lineBetween(grave.x + y * 0.11, grave.y + x * 0.14, grave.x + x * 0.7, grave.y + y * 0.7)
                this.ground.lineBetween(grave.x + x * 0.7, grave.y + y * 0.7, grave.x + x * 0.9 - y * 0.26, grave.y + y)
            }
        }
    }

    drawPickupMarkers(elapsed, pickups) {
        for (const item of pickups) {
            const age = elapsed - item.born
            const pulse = 0.5 + Math.sin(age / 350) * 0.5
            const color = PICKUP_COLORS[item.kind] ?? 0xffe9ad
            this.ground.fillStyle(0x231c24, 0.7)
            this.ground.fillEllipse(item.x, item.y + 12, 34, 13)
            this.ground.lineStyle(2, color, 0.23 + pulse * 0.43)
            this.ground.strokeEllipse(item.x, item.y + 12, 36 + pulse * 6, 14 + pulse * 2)
        }
    }

    drawWeapon(player, angle, weapon, elapsed) {
        const { ink } = this
        let gripAngle = angle
        if (weapon === 'shovel' && this.swing) {
            const progress = (elapsed - this.swing.start) / SHOVEL_SWING_MS
            if (progress >= 1) {
                this.swing = null
            } else {
                gripAngle = this.swing.angle - 1.45 + 2.8 * Math.sin(progress * Math.PI / 2)
                const fade = (1 - progress) * Math.min(1, progress * 11)
                const end = gripAngle + 0.14
                const start = end - 1.62
                ink.lineStyle(13, 0xf7bf73, fade * 0.22)
                ink.beginPath().arc(player.x, player.y, 79, start, end).strokePath()
                ink.lineStyle(3, 0xffe2aa, fade * 0.87)
                ink.beginPath().arc(player.x, player.y, 85, start + 0.24, end).strokePath()
                ink.lineStyle(1, 0xfff5da, fade)
                ink.beginPath().arc(player.x, player.y, 88, start + 0.7, end).strokePath()
            }
        }

        const cos = Math.cos(gripAngle)
        const sin = Math.sin(gripAngle)
        const at = (front, side) => ({ x: player.x + front * cos - side * sin, y: player.y + front * sin + side * cos })
        const line = (width, color, fromFront, fromSide, toFront, toSide) => {
            const from = at(fromFront, fromSide)
            const to = at(toFront, toSide)
            ink.lineStyle(width, color)
            ink.lineBetween(from.x, from.y, to.x, to.y)
        }

        if (weapon === 'shovel') {
            const blade = this.swing ? 56 : 37
            line(6, 0x3a2927, 11, 8, blade + 4, 9)
            line(3, 0xd1a278, 13, 7, blade + 3, 8)
            ink.fillStyle(0x282f36)
            ink.fillPoints([at(blade, 1), at(blade + 9, 1), at(blade + 18, 8), at(blade + 10, 16), at(blade, 16)], true)
            ink.fillStyle(0x91adad)
            ink.fillPoints([at(blade + 2, 3), at(blade + 9, 3), at(blade + 16, 8), at(blade + 9, 14), at(blade + 2, 14)], true)
            line(1.5, 0xcee0cc, blade + 15, 8, blade + 8, 13)
            return
        }

        const longGun = weapon === 'shotgun'
        const end = longGun ? 47 : 33
        line(9, 0x252832, 12, 6, end, 6)
        line(3, 0x9daaaa, 17, 4, end, 4)
        line(4, longGun ? 0x9f6549 : 0x64666d, 9, 8, longGun ? 27 : 23, 8)
        line(5, 0x24262b, end, 2, end, 10)
    }

    drawMuzzle(elapsed) {
        if (!this.flash) return
        const { x, y, size, angle, start } = this.flash
        const fade = 1 - (elapsed - start) / 85
        if (fade <= 0) {
            this.flash = null
            return
        }
        this.ink.fillStyle(0xffb861, fade * 0.3)
        this.ink.fillCircle(x, y, size)
        this.ink.fillStyle(0xfff3cf, fade)
        this.ink.fillTriangle(
            x - 6 * Math.sin(angle), y + 6 * Math.cos(angle),
            x + 6 * Math.sin(angle), y - 6 * Math.cos(angle),
            x + size * Math.cos(angle), y + size * Math.sin(angle),
        )
    }
}

import Phaser from 'phaser'
import { CombatEffects } from './combat/effects.js'
import { Navigation, rayBody, rayCircle } from './combat/navigation.js'

const DURATION = 300_000
const PLAYER_SPEED = 248
const WEAPONS = {
    shovel: { label: 'Shovel', cooldown: 510, reach: 96, damage: 57 },
    handgun: { label: 'Handgun', cooldown: 175, reach: 680, damage: 24, rounds: 28, pellets: 1, spread: 0.035 },
    shotgun: { label: 'Shotgun', cooldown: 785, reach: 308, damage: 17, rounds: 10, pellets: 8, spread: 0.68 },
}
const PICKUP_NOTICES = {
    flashlight: 'Flashlight found • beam on',
    health: 'Field dressing • +35 health',
}
const ENEMY_TYPES = {
    zombie: { health: 48, speed: 105, contact: 13, radius: 16 },
    skeleton: { health: 36, speed: 145, contact: 17, radius: 14 },
}

export class Combat {
    constructor(scene, world, audio) {
        this.scene = scene
        this.world = world
        this.audio = audio
        this.random = new Phaser.Math.RandomDataGenerator([`${world.seed ?? Math.random()}:horde`])
        this.navigation = new Navigation(world)
        this.fx = new CombatEffects(scene, new Phaser.Math.RandomDataGenerator([`${world.seed ?? 'opg'}:effects`]))
        this.duration = DURATION
        this.elapsed = 0
        this.health = 100
        this.kills = 0
        this.weapon = 'shovel'
        this.ammo = { handgun: 0, shotgun: 0 }
        this.unlocked = { handgun: false, shotgun: false }
        this.flashlight = false
        this.aimAngle = 0
        this.result = null
        this.notice = 'Break supply crates to find weapons'
        this.noticeUntil = 4800
        this.damageUntil = 0
        this.shotUntil = 0
        this.shotWeapon = null
        this.nextAttack = 0
        this.nextSpawn = 2200
        this.nextPath = 0
        this.graves = []
        this.pickups = []
        this.buckets = new Map()

        scene.physics.world.setBounds(0, 0, world.width, world.height)
        this.player = scene.physics.add.sprite(world.spawn.x, world.spawn.y, 'survivor')
            .setDepth(4).setCollideWorldBounds(true).setMaxVelocity(PLAYER_SPEED)
        this.setActorBody(this.player, 15)
        this.enemies = scene.physics.add.group({ allowGravity: false })
        scene.physics.add.collider(this.player, world.solids)
        scene.physics.add.collider(this.player, world.crates)
        scene.physics.add.collider(this.enemies, world.solids)
        scene.physics.add.collider(this.enemies, world.crates, (enemy) => {
            enemy.nudgeUntil = this.elapsed + 450
        })
    }

    update(deltaMs, controls) {
        if (this.result) return
        const step = Math.max(0, Math.min(deltaMs, DURATION - this.elapsed))
        this.elapsed += step
        this.moveAndAim(controls)
        this.updateSpawns(step)
        this.updateEnemies(step)
        this.updatePickups(step)
        this.fx.draw(step, this.elapsed, this)

        if (this.elapsed >= DURATION) this.finish('victory')
        else if (this.health <= 0) this.finish('defeat')
    }

    moveAndAim({ moveX = 0, moveY = 0, aimAngle, attack, switchWeapon }) {
        const magnitude = Math.max(1, Math.hypot(moveX, moveY))
        this.player.setVelocity(moveX * PLAYER_SPEED / magnitude, moveY * PLAYER_SPEED / magnitude)
        if (Number.isFinite(aimAngle)) this.aimAngle = aimAngle
        this.player.setRotation(this.aimAngle)
        if (this.elapsed >= this.damageUntil) this.player.clearTint()

        if (switchWeapon) this.selectWeapon(switchWeapon)
        if (attack && this.elapsed >= this.nextAttack) this.attack()
    }

    selectWeapon(selection) {
        const available = ['shovel', ...Object.keys(this.unlocked).filter((weapon) => this.unlocked[weapon])]
        const choice = selection === 'next' ? available[(available.indexOf(this.weapon) + 1) % available.length] : selection
        if (available.includes(choice)) this.weapon = choice
    }

    setActorBody(sprite, radius) {
        sprite.body.setAllowGravity(false)
        sprite.setCircle(radius, sprite.width * 0.5 - radius, sprite.height * 0.5 - radius)
    }

    attack() {
        if (this.weapon !== 'shovel' && this.ammo[this.weapon] <= 0) {
            this.weapon = 'shovel'
            this.setNotice('Out of ammo • shovel equipped', 1900)
        }
        const weapon = WEAPONS[this.weapon]
        this.nextAttack = this.elapsed + weapon.cooldown
        this.audio?.play(this.weapon)

        if (this.weapon === 'shovel') {
            this.swingShovel(weapon)
        } else {
            this.fireGun(weapon)
        }
    }

    swingShovel(weapon) {
        const { x, y } = this.player
        const cos = Math.cos(this.aimAngle)
        const sin = Math.sin(this.aimAngle)
        this.fx.shovel(this.aimAngle, this.elapsed)
        this.fx.spray('dirt', x + cos * 62, y + sin * 62, 5, 70, this.aimAngle, 1.35)
        this.hitMeleeGroup(this.enemies, weapon, x, y, cos, sin, this.hitEnemy.bind(this))
        this.hitMeleeGroup(this.world.crates, weapon, x, y, cos, sin, this.hitCrate.bind(this))
    }

    hitMeleeGroup(group, weapon, x, y, cos, sin, hit) {
        for (const actor of group.getChildren().slice()) {
            if (!actor.active) continue
            const dx = actor.x - x
            const dy = actor.y - y
            const distance = Math.hypot(dx, dy)
            if (distance > weapon.reach) continue
            if (distance >= 1) {
                if ((dx * cos + dy * sin) / distance < 0.33) continue
                if (this.blockedDistance(x, y, dx / distance, dy / distance, distance) < distance) continue
            }
            hit(actor, weapon.damage, distance < 1 ? this.aimAngle : Math.atan2(dy, dx), 290)
        }
    }

    fireGun(weapon) {
        const { x, y } = this.player
        this.ammo[this.weapon]--
        this.shotWeapon = this.weapon
        this.shotUntil = this.elapsed + 95
        const barrel = this.weapon === 'shotgun' ? 49 : 35
        const cos = Math.cos(this.aimAngle)
        const sin = Math.sin(this.aimAngle)
        const muzzleX = x + cos * barrel - sin * 6
        const muzzleY = y + sin * barrel + cos * 6
        this.fx.muzzle(muzzleX, muzzleY, this.aimAngle, this.weapon, this.elapsed)

        const impacts = new Map()
        for (let pellet = 0; pellet < weapon.pellets; pellet++) {
            const spread = weapon.pellets === 1 ? 0 : pellet / (weapon.pellets - 1) - 0.5
            const angle = this.aimAngle + spread * weapon.spread + this.random.realInRange(-0.022, 0.022)
            const dx = Math.cos(angle)
            const dy = Math.sin(angle)
            const impact = this.firstImpact(x, y, dx, dy, weapon.reach)
            const hitX = x + dx * impact.distance
            const hitY = y + dy * impact.distance
            this.fx.trace(
                impact.distance >= barrel ? muzzleX : x, impact.distance >= barrel ? muzzleY : y,
                hitX, hitY, weapon.pellets === 1 ? 1.9 : 0.9,
            )
            if (impact.actor) {
                const damage = weapon.pellets === 1 ? weapon.damage : weapon.damage * (1 - 0.45 * impact.distance / weapon.reach)
                const total = impacts.get(impact.actor)?.damage ?? 0
                impacts.set(impact.actor, { damage: total + damage, angle })
            } else if (impact.distance < weapon.reach) {
                this.fx.spray('metal', hitX, hitY, 3, 105, angle + Math.PI, 1.6)
            }
        }

        for (const [actor, impact] of impacts) {
            if (actor.kind) this.hitEnemy(actor, impact.damage, impact.angle, this.weapon === 'shotgun' ? 350 : 175)
            else this.hitCrate(actor, impact.damage, impact.angle)
        }
    }

    firstImpact(x, y, dx, dy, reach) {
        let distance = this.blockedDistance(x, y, dx, dy, reach)
        let actor = null
        for (const crate of this.world.crates.getChildren()) {
            const hit = rayBody(x, y, dx, dy, crate.body, distance)
            if (hit >= distance) continue
            distance = hit
            actor = crate
        }
        for (const enemy of this.enemies.getChildren()) {
            const hit = rayCircle(enemy.x - x, enemy.y - y, dx, dy, enemy.body.radius + 4)
            if (hit >= distance) continue
            distance = hit
            actor = enemy
        }
        return { actor, distance }
    }

    blockedDistance(x, y, dx, dy, reach) {
        let distance = reach
        const x2 = x + dx * reach
        const y2 = y + dy * reach
        const left = Math.min(x, x2)
        const top = Math.min(y, y2)
        const right = Math.max(x, x2)
        const bottom = Math.max(y, y2)
        for (const solid of this.world.solids.getChildren()) {
            const body = solid.body
            if (body.left > right || body.right < left || body.top > bottom || body.bottom < top) continue
            distance = Math.min(distance, rayBody(x, y, dx, dy, body, distance))
        }
        return distance
    }

    hitEnemy(enemy, damage, angle, knockback) {
        if (!enemy.active) return
        enemy.hp -= damage
        const defeated = enemy.hp <= 0
        this.fx.spray(enemy.kind, enemy.x, enemy.y, defeated ? 17 : 7, defeated ? 170 : 100, angle, 1.8)
        if (defeated) {
            this.kills++
            enemy.destroy()
        } else {
            enemy.flashUntil = this.elapsed + 105
            enemy.kickX = Math.cos(angle) * knockback
            enemy.kickY = Math.sin(angle) * knockback
            enemy.setTintFill(0xffe9cd)
            this.audio?.play('hit')
        }
    }

    hitCrate(crate, damage, angle) {
        if (!crate.active) return
        crate.hp = (crate.hp ?? 34) - damage
        const destroyed = crate.hp <= 0
        this.fx.spray('wood', crate.x, crate.y, destroyed ? 26 : 6, destroyed ? 190 : 100, angle, 2.3)
        if (!destroyed) {
            crate.setTint(0xffcfad)
            return
        }
        const loot = crate.loot ?? this.pickSupply()
        const { x, y } = crate
        crate.destroy()
        if (loot) this.dropPickup(loot, x, y)
        this.audio?.play('break')
    }

    pickSupply() {
        const roll = this.random.frac()
        if (roll < 0.23) return 'health'
        if (roll < 0.67) return 'ammo'
        if (roll < 0.72 && !this.flashlight) return 'flashlight'
        return null
    }

    dropPickup(kind, x, y) {
        const object = this.scene.add.image(x, y, kind).setDepth(3)
        this.pickups.push({ kind, x, y, object, born: this.elapsed })
    }

    updatePickups(step) {
        const maxPull = 250 * step / 1000
        for (let i = this.pickups.length - 1; i >= 0; i--) {
            const item = this.pickups[i]
            const dx = this.player.x - item.x
            const dy = this.player.y - item.y
            const distance = Math.hypot(dx, dy)
            const available = item.kind !== 'health' || this.health < 95
            if (distance < 29 && available) {
                this.collect(item.kind)
                this.fx.spray('glow', item.x, item.y, 13, 115)
                item.object.destroy()
                this.pickups.splice(i, 1)
                continue
            }
            if (available && distance < 85 && this.elapsed - item.born > 210) {
                const pull = Math.min(distance, maxPull) / distance
                item.x += dx * pull
                item.y += dy * pull
            }
            const bob = Math.sin((this.elapsed - item.born) / 290) * 4
            item.object.setPosition(item.x, item.y + bob)
            item.object.setAngle(bob * 1.65)
        }
    }

    collect(kind) {
        this.audio?.play('pickup')
        switch (kind) {
            case 'handgun':
            case 'shotgun': {
                const discovered = !this.unlocked[kind]
                const rounds = WEAPONS[kind].rounds
                this.unlocked[kind] = true
                this.ammo[kind] += rounds
                if (discovered) this.weapon = kind
                this.setNotice(`${WEAPONS[kind].label} ${discovered ? 'found' : 'resupply'} • +${rounds} rounds`)
                break
            }
            case 'ammo':
                this.ammo.handgun += 18
                this.ammo.shotgun += 6
                this.setNotice('Ammo • +18 pistol / +6 shotgun')
                break
            case 'health': {
                const recovered = Math.min(35, 100 - this.health)
                this.health += recovered
                this.setNotice(recovered === 35 ? PICKUP_NOTICES.health : `Field dressing • +${recovered} health`)
                break
            }
            case 'flashlight':
                this.flashlight = true
                this.setNotice(PICKUP_NOTICES.flashlight)
                break
        }
    }

    setNotice(text, duration = 2700) {
        this.notice = text
        this.noticeUntil = this.elapsed + duration
    }

    updateSpawns(step) {
        if (this.elapsed >= this.nextPath) {
            this.navigation.update(this.player.x, this.player.y)
            this.nextPath = this.elapsed + 260
            this.removeDistantEnemies()
        }
        for (let i = this.graves.length - 1; i >= 0; i--) {
            const grave = this.graves[i]
            if (this.elapsed >= grave.readyAt) {
                if (Math.hypot(grave.x - this.player.x, grave.y - this.player.y) >= 75) {
                    this.emerge(grave)
                    this.graves.splice(i, 1)
                } else {
                    grave.readyAt = this.elapsed + 230
                }
                continue
            }
            grave.dustIn -= step
            if (grave.dustIn <= 0) {
                this.fx.spray('dirt', grave.x, grave.y, 2, 47)
                grave.dustIn = 180
            }
        }
        if (this.elapsed < this.nextSpawn) return

        const night = this.elapsed / DURATION
        const lastStand = night > 0.88
        const limit = 10 + Math.floor(night * 48) + (lastStand ? 14 : 0)
        const burst = Math.min(
            this.elapsed < 3000 ? 2 : 2 + Math.floor(night * 4) + (lastStand ? 1 : 0),
            limit - this.enemies.getLength() - this.graves.length,
        )
        const heading = this.random.realInRange(-Math.PI, Math.PI)
        for (let i = 0; i < burst; i++) this.placeGrave(night, heading + i * 0.92)
        this.nextSpawn = this.elapsed + Math.max(950, 4200 - night * 3150) + this.random.integerInRange(-190, 255)
    }

    removeDistantEnemies() {
        for (const enemy of this.enemies.getChildren().slice()) {
            const dx = enemy.x - this.player.x
            const dy = enemy.y - this.player.y
            if (dx * dx + dy * dy > 1810 * 1810) enemy.destroy()
        }
    }

    placeGrave(night, heading) {
        const { player, world } = this
        const keepAway = 58
        for (let attempt = 0; attempt < 21; attempt++) {
            const angle = heading + this.random.realInRange(-0.45, 0.45) + attempt * 1.6
            const distance = this.random.realInRange(315 + night * 25, 525 + night * 110)
            const x = player.x + Math.cos(angle) * distance
            const y = player.y + Math.sin(angle) * distance
            if (x < keepAway || x > world.width - keepAway || y < keepAway || y > world.height - keepAway) continue
            if (!this.navigation.canSpawn(x, y) || this.nearBlocker(x, y)) continue
            if (this.graves.some((grave) => Math.hypot(grave.x - x, grave.y - y) < 58)) continue
            const delay = this.random.integerInRange(1030, 1510)
            this.graves.push({
                x, y, delay, readyAt: this.elapsed + delay, dustIn: 0, angle,
                kind: this.random.frac() < Math.max(0, night * 0.48 - 0.027) ? 'skeleton' : 'zombie',
            })
            return
        }
    }

    nearBlocker(x, y) {
        const buffer = 29
        for (const group of [this.world.solids, this.world.crates]) {
            for (const { body } of group.getChildren()) {
                if (x > body.left - buffer && x < body.right + buffer && y > body.top - buffer && y < body.bottom + buffer) {
                    return true
                }
            }
        }
        return false
    }

    emerge(grave) {
        const { x, y, kind } = grave
        const profile = ENEMY_TYPES[kind]
        const enemy = this.enemies.create(x, y, kind).setDepth(3).setCollideWorldBounds(true)
        this.setActorBody(enemy, profile.radius)
        enemy.kind = kind
        enemy.hp = profile.health
        enemy.speed = profile.speed + this.random.realInRange(-14, 19)
        enemy.contactDamage = profile.contact
        enemy.kickX = 0
        enemy.kickY = 0
        enemy.nudge = this.random.frac() < 0.5 ? -1 : 1
        enemy.nudgeUntil = 0
        enemy.flashUntil = 0
        enemy.awake = this.elapsed + 280
        enemy.setAlpha(0.3)
        this.fx.spray('dirt', x, y, 18, 145)
        if (Math.hypot(x - this.player.x, y - this.player.y) < 410 && this.audio) this.audio.play('emerge')
    }

    updateEnemies(step) {
        this.buckets.clear()
        const enemies = this.enemies.getChildren()
        for (const enemy of enemies) {
            const cell = this.crowdCell(enemy.x, enemy.y)
            if (!this.buckets.has(cell)) this.buckets.set(cell, [])
            this.buckets.get(cell).push(enemy)
        }
        const drag = Math.pow(0.004, step / 1000)
        for (const enemy of enemies) {
            const dx = this.player.x - enemy.x
            const dy = this.player.y - enemy.y
            const distance = Math.hypot(dx, dy)
            if (this.elapsed < enemy.awake) {
                enemy.setAlpha(1 - (enemy.awake - this.elapsed) / 400)
                enemy.setRotation(Math.atan2(dy, dx))
                continue
            }
            if (enemy.alpha !== 1) enemy.setAlpha(1)
            if (this.elapsed >= enemy.flashUntil && enemy.isTinted) enemy.clearTint()
            if (distance < enemy.body.radius + 17 && this.elapsed >= this.damageUntil && this.elapsed < DURATION) {
                this.hurt(enemy)
            }
            const next = this.navigation.direction(enemy.x, enemy.y, this.player.x, this.player.y)
            let aimX = next < 0 ? dx : this.navigation.centerX(next) - enemy.x
            let aimY = next < 0 ? dy : this.navigation.centerY(next) - enemy.y
            if (enemy.nudgeUntil > this.elapsed) {
                const steer = aimX
                aimX -= aimY * enemy.nudge
                aimY += steer * enemy.nudge
            }
            const length = Math.max(0.01, Math.hypot(aimX, aimY))
            const speed = enemy.speed * (1 + this.elapsed / DURATION * 0.27)
            const approach = Math.min(1, Math.max(0, (distance - 24) / 10))
            const crowd = this.separate(enemy)
            const vx = aimX / length * speed * approach + crowd.x * 2.6 + enemy.kickX
            const vy = aimY / length * speed * approach + crowd.y * 2.6 + enemy.kickY
            enemy.setVelocity(vx, vy)
            if (distance > 15) enemy.setRotation(Math.atan2(aimY, aimX))
            enemy.kickX *= drag
            enemy.kickY *= drag
        }
    }

    crowdCell(x, y) {
        return Math.floor(x / 55) + Math.floor(y / 55) * 256
    }

    separate(enemy) {
        const cell = this.crowdCell(enemy.x, enemy.y)
        let x = 0
        let y = 0
        for (let row = -1; row <= 1; row++) {
            for (let col = -1; col <= 1; col++) {
                const neighbors = this.buckets.get(cell + row * 256 + col)
                if (!neighbors) continue
                for (const other of neighbors) {
                    if (other === enemy) continue
                    const dx = enemy.x - other.x
                    const dy = enemy.y - other.y
                    const distance = Math.hypot(dx, dy)
                    if (distance >= 36 || distance < 0.01) continue
                    const force = (36 - distance) / distance
                    x += dx * force
                    y += dy * force
                }
            }
        }
        return { x, y }
    }

    hurt(enemy) {
        this.health = Math.max(0, this.health - enemy.contactDamage)
        this.damageUntil = this.elapsed + 870
        this.player.setTint(0xff8e7c)
        this.fx.spray('zombie', this.player.x, this.player.y, 13, 138)
        this.audio?.play('hurt')
    }

    finish(result) {
        this.result = result
        this.player.setVelocity(0, 0)
        for (const enemy of this.enemies.getChildren()) enemy.setVelocity(0, 0)
        this.audio?.play(result)
    }
}

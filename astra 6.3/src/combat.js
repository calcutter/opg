import { createActorArt } from './actorArt.js'
import { makeTerrain } from './actorPath.js'

const { random, cos, sin, hypot, abs, min, max, PI } = Math
const rand = (a, b) => a + (b - a) * random()
const choose = (a) => a[Math.floor(random() * a.length)]
const bone = [0xfff4d3, 0xbbc7cc, 0x8bfade, 0x4d8d8d]
const wood = [0xffc85a, 0xd27d32, 0xffe7a8, 0x9a4a2d]
const sparks = [0xffd769, 0xfff0b2, 0xfffcff]
const ammoPack = { handgun: 42, shotgun: 12 }

// Distance to a wall along a ray. Crates also stop shots until they break.
function wallHit(x, y, dx, dy, wall) {
  const a = (wall.x - wall.w / 2 - x) / dx,
    b = (wall.x + wall.w / 2 - x) / dx
  const c = (wall.y - wall.h / 2 - y) / dy,
    d = (wall.y + wall.h / 2 - y) / dy
  const near = max(0, min(a, b), min(c, d))
  return near <= min(max(a, b), max(c, d)) ? near : Infinity
}

export function createCombat(scene, world, sfx) {
  createActorArt(scene)
  const player = { x: world.width / 2, y: world.height / 2, hp: 100, angle: 0, flashlight: false, r: 18 }
  const inventory = { handgun: 0, shotgun: 0 }
  const enemies = [],
    drops = [],
    particles = [],
    lines = []
  const game = {
    player,
    kills: 0,
    weapon: 'shovel',
    inventory,
    get ammo() {
      return inventory[this.weapon] || 0
    },
    update,
  }
  const image = (x, y, key, scale = 3, depth = y) =>
    scene.add
      .image(x, y, 'opg-' + key)
      .setScale(scale)
      .setDepth(depth)
  const shadow = (x, y, size) => image(x, y, 'shadow', size, -1).setAlpha(0.45)
  const crates = world.crates.map(({ x, y }) => ({
    x,
    y,
    w: 54,
    h: 54,
    hp: 38,
    sprite: image(x, y, 'crate'),
    shade: shadow(x, y + 27, 3.3),
    star: image(x + 22, y - 25, 'glint', 2, y + 1),
  }))
  const terrain = makeTerrain(world, crates)
  const hero = image(player.x, player.y, 'hero0')
  const shade = shadow(player.x, player.y + 32, 2.65)
  const weapon = image(player.x, player.y, 'shovel').setOrigin(0.16, 0.5)
  const slash = image(0, 0, 'slash', 3, 6000).setVisible(false)
  const flash = image(0, 0, 'halo', 2, 6001).setVisible(false)
  const hurt = image(0, 0, 'flash', 2, 6002).setVisible(false)
  const fx = scene.add.graphics().setDepth(6010)
  let clock = 0,
    cooldown = 0,
    immune = 0,
    step = 0,
    stride = 0,
    spawnDue = 1.8,
    opened = 0
  let swing = 1,
    swingAngle = 0,
    swingDir = 1,
    fireFlash = 0
  const notice = (text) => scene.events.emit('notice', text)

  function burst(x, y, colors, n, speed = 170, gravity = 430, angle = null) {
    for (let i = 0; i < n && particles.length < 350; i++) {
      const a = angle === null ? rand(0, 2 * PI) : angle + rand(-0.5, 0.5)
      const v = rand(0.25, 1) * speed
      particles.push({
        x,
        y,
        vx: cos(a) * v,
        vy: sin(a) * v - gravity * 0.22,
        g: gravity,
        color: choose(colors),
        size: choose([3, 4, 6, 8]),
        life: rand(0.18, 0.46),
      })
    }
  }
  function renderFx(dt) {
    fx.clear()
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i]
      p.life -= dt
      if (p.life <= 0) {
        particles.splice(i, 1)
        continue
      }
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.vy += p.g * dt
      const s = p.size * min(1, p.life * 8)
      fx.fillStyle(p.color, 1).fillRect(Math.round(p.x), Math.round(p.y), s, s)
    }
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i]
      fx.lineStyle(6, 0xff9d3a, l.life * 3).lineBetween(l.x, l.y, l.u, l.v)
      fx.lineStyle(2, 0xfffdce, l.life * 12).lineBetween(l.x, l.y, l.u, l.v)
      l.life -= dt
      if (l.life <= 0) lines.splice(i, 1)
    }
    for (const c of crates) {
      const twinkle = max(0, sin(clock * 3 + c.x * 0.02 + c.y * 0.03))
      c.star.setAlpha(twinkle).setScale(1.4 * twinkle)
    }
  }
  function drop(x, y, key) {
    drops.push({
      x,
      y,
      key,
      sprite: image(x, y, key, 2.6, y + 2),
      shine: image(x, y, key === 'heart' ? 'flash' : 'halo', 1.75, y + 1),
      star: image(x, y, 'glint', 2, y + 3),
      shade: shadow(x, y + 15, 2.3),
      ready: clock + 0.18,
    })
  }
  function collect(dt) {
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i],
        k = d.key
      const dx = player.x - d.x,
        dy = player.y - d.y,
        dist = hypot(dx, dy)
      const bob = sin(clock * 4 + d.ready)
      d.shine.setPosition(d.x, d.y).setAlpha(0.75 + bob * 0.2)
      d.star.setPosition(d.x + 20, d.y - 22 + bob * 5).setScale(1.45 + bob * 0.55)
      d.sprite.setPosition(d.x, d.y - 5 + bob * 5)
      d.shade.setPosition(d.x, d.y + 15)
      if (d.ready > clock || dist > 145 || (k === 'heart' && player.hp === 100)) continue
      if (dist > 48) {
        d.x += (dx / dist) * 460 * dt
        d.y += (dy / dist) * 460 * dt
        continue
      }
      if (k === 'heart') {
        const heal = min(100 - player.hp, 30)
        player.hp += heal
        notice('+' + heal + ' HEALTH')
      } else if (k === 'flashlight') {
        player.flashlight = true
        notice('FLASHLIGHT')
      } else {
        const qty = ammoPack[k]
        const equip = inventory[k] === 0
        inventory[k] += qty
        if (equip) game.weapon = k
        notice(k.toUpperCase() + '  +' + qty)
      }
      sfx('pickup')
      burst(player.x, player.y, sparks, 15)
      d.sprite.destroy()
      d.shine.destroy()
      d.shade.destroy()
      d.star.destroy()
      drops.splice(i, 1)
    }
  }
  function breakCrate(c) {
    c.sprite.destroy()
    c.shade.destroy()
    c.star.destroy()
    terrain.remove(c)
    crates.splice(crates.indexOf(c), 1)
    burst(c.x, c.y, wood, 26, 200)
    sfx('crate')
    const first = ['handgun', 'flashlight', 'shotgun']
    const item =
      first[opened++] || (player.hp <= 65 && random() < 0.42 ? 'heart' : choose(['shotgun', 'handgun']))
    drop(c.x, c.y, item)
  }

  function spawn(time, angle = null, range = null) {
    const difficulty = time / 300
    for (let i = 0; i < 32; i++) {
      const a = i < 8 && angle !== null ? angle + rand(-0.45, 0.45) : rand(-PI, PI)
      const r = range || rand(330, 620)
      const x = player.x + cos(a) * r,
        y = player.y + sin(a) * r
      if (!terrain.open(x, y) || enemies.some((e) => (e.x - x) ** 2 + (e.y - y) ** 2 < 75 ** 2)) continue
      const roll = random()
      const swift = time > 32 && roll < 0.13 + difficulty * 0.18
      const heavy = time > 70 && roll > 0.93 - difficulty * 0.12
      const type = swift ? 'swift' : heavy ? 'guard' : 'bone'
      const size = swift ? 2.5 : heavy ? 3.65 : 3
      const e = {
        x,
        y,
        r: swift ? 14 : heavy ? 19 : 17,
        type,
        hp: swift ? 34 : heavy ? 92 : 40,
        speed:
          (swift ? 165 + difficulty * 82 : heavy ? 74 + difficulty * 50 : 89 + difficulty * 53) *
          rand(0.9, 1.1),
        vx: 0,
        vy: 0,
        stun: 0,
        rise: rand(0.86, 1.28),
        offset: rand(0, PI * 2),
        sprite: image(x, y, type + '0', size).setVisible(false),
        shade: shadow(x, y + size * 10, size * 0.85),
        hole: image(x, y + size * 10, 'hole', size, y - 0.2),
        mist: image(x, y, 'mist', size * 0.62, y - 0.1),
      }
      enemies.push(e)
      if (r < 510) sfx('rise')
      return
    }
  }
  function removeEnemy(e) {
    e.sprite.destroy()
    e.shade.destroy()
    e.mist?.destroy()
    e.hole?.destroy()
    enemies.splice(enemies.indexOf(e), 1)
  }
  function damage(e, amount, angle, push) {
    e.hp -= amount
    if (e.w) {
      if (e.hp <= 0) breakCrate(e)
      else burst(e.x, e.y, wood, 5)
      return
    }
    const force = e.type === 'guard' ? push * 0.54 : push
    e.stun = e.type === 'guard' ? 0.08 : 0.17
    e.vx = cos(angle) * force
    e.vy = sin(angle) * force
    burst(e.x, e.y, bone, e.hp <= 0 ? 17 : 5, 150)
    if (e.hp <= 0) {
      game.kills++
      sfx('kill')
      if (player.hp <= 78 && random() < (player.hp < 45 ? 0.22 : 0.11)) drop(e.x, e.y, 'heart')
      else if (game.kills % 15 === 0) drop(e.x, e.y, choose(['shotgun', 'handgun']))
      removeEnemy(e)
    }
  }
  function melee() {
    swing = 0
    swingDir *= -1
    swingAngle = player.angle
    cooldown = 0.39
    sfx('swing')
    let hit = false
    for (const e of [...enemies, ...crates]) {
      if (e.rise > 0.35) continue
      const dx = e.x - player.x,
        dy = e.y - player.y,
        d = hypot(dx, dy)
      if (d > 105 + (e.r || 22) || (d > 48 && dx * cos(swingAngle) + dy * sin(swingAngle) < -0.05 * d))
        continue
      const a = Math.atan2(dy, dx)
      if (world.solids.some((w) => wallHit(player.x, player.y, cos(a) || 1e-8, sin(a) || 1e-8, w) < d - 15))
        continue
      damage(e, 46, a, 440)
      hit = true
    }
    if (hit) sfx('hit')
  }
  function shoot() {
    const wide = game.weapon === 'shotgun'
    const angle = player.angle,
      x = player.x,
      y = player.y
    const range = wide ? 355 : 800,
      count = wide ? 10 : 1
    const muzzle = wide ? 76 : 62
    const u = x + muzzle * cos(angle),
      v = y + muzzle * sin(angle)
    const walls = world.solids.filter(
      (w) => abs(w.x - x) < w.w / 2 + range && abs(w.y - y) < w.h / 2 + range,
    )
    fireFlash = wide ? 0.105 : 0.065
    flash.setPosition(u, v).setScale(wide ? 3.6 : 2.2)
    burst(u, v, sparks, wide ? 17 : 6, 230, 80, angle)
    cooldown = wide ? 0.87 : 0.155
    sfx(wide ? 'shotgun' : 'pistol')
    scene.cameras.main.shake(wide ? 90 : 40, wide ? 0.004 : 0.0012, true)
    let hit = false
    for (let i = 0; i < count; i++) {
      const a = angle + (wide ? (i - 4.5) * 0.083 + rand(-0.025, 0.025) : rand(-0.016, 0.016))
      const dx = cos(a) || 1e-8,
        dy = sin(a) || 1e-8
      let dist = range,
        target = null
      for (const w of walls) dist = min(dist, wallHit(x, y, dx, dy, w))
      for (const c of crates) {
        const t = wallHit(x, y, dx, dy, c)
        if (t < dist) {
          dist = t
          target = c
        }
      }
      for (const e of enemies) {
        if (e.rise > 0.35) continue
        const ex = e.x - x,
          ey = e.y - y
        const r = e.r + 13,
          side = ex * dy - ey * dx,
          forward = ex * dx + ey * dy
        if (abs(side) > r || forward < 0) continue
        const t = max(0, forward - Math.sqrt(r * r - side * side))
        if (t < dist) {
          dist = t
          target = e
        }
      }
      const endX = x + dx * dist,
        endY = y + dy * dist
      if (dist > muzzle) lines.push({ x: u, y: v, u: endX, v: endY, life: 0.075 })
      if (target) {
        damage(target, wide ? 32 : 23, a, wide ? 405 : 122)
        hit = true
      } else if (dist < range) burst(endX, endY, sparks, 4)
    }
    if (hit) sfx('hit')
    if (--inventory[game.weapon] === 0) {
      game.weapon = 'shovel'
      notice('OUT OF AMMO')
    }
  }
  function updateHero(dt, input) {
    const p = player
    const moving = abs(input.mx) + abs(input.my) > 0.03
    immune -= dt
    cooldown -= dt
    swing += dt
    fireFlash -= dt
    p.angle = input.angle
    if (input.select === 'shovel' || inventory[input.select] > 0) game.weapon = input.select
    if (moving) {
      terrain.move(p, input.mx * 255 * dt, input.my * 255 * dt)
      stride += dt * 13
      if ((step -= dt) <= 0) {
        step = 0.28
        sfx('step')
        burst(p.x, p.y + 31, [0xc4ae85, 0xd0a673], 2, 33, 180)
      }
    }
    if (input.fire && cooldown <= 0) {
      if (game.weapon === 'shovel') melee()
      else shoot()
    }
    const bob = moving ? abs(sin(stride)) * 4 : sin(clock * 3) * 1.4
    const frame = moving ? Math.round(sin(stride)) : 0
    hero
      .setTexture('opg-hero' + frame)
      .setPosition(p.x, p.y - bob)
      .setFlipX(cos(p.angle) < 0)
      .setDepth(p.y)
      .setAlpha(immune > 0 && sin(immune * 42) > 0 ? 0.52 : 1)
    shade.setPosition(p.x, p.y + 32)
    const striking = swing < 0.24,
      shovel = game.weapon === 'shovel'
    const a = striking
      ? swingAngle + swingDir * (min(1, swing / 0.19) * 2.96 - 1.48)
      : p.angle + (shovel ? 0.32 * swingDir : 0)
    const reach = striking ? 36 : shovel ? 26 : 19 + min(0, -fireFlash * 110)
    weapon
      .setTexture('opg-' + (striking ? 'shovel' : game.weapon))
      .setPosition(p.x + cos(a) * reach, p.y + sin(a) * reach + 6 - bob)
      .setRotation(a)
      .setFlipY(cos(a) < 0)
      .setDepth(p.y + (sin(a) < -0.48 ? -0.1 : 0.1))
      .setAlpha(hero.alpha)
    slash
      .setVisible(striking)
      .setPosition(p.x, p.y)
      .setRotation(a)
      .setFlipY(swingDir < 0)
      .setAlpha(min(1, swing / 0.055, max(0, (0.24 - swing) / 0.08)))
    flash.setVisible(fireFlash > 0).setAlpha(min(1, max(0, fireFlash * 22)))
    hurt.setPosition(p.x, p.y).setAlpha(max(0, (immune - 0.76) * 3))
  }

  function updateHorde(dt, time) {
    terrain.flood(player)
    if (time >= spawnDue && enemies.length < 92) {
      spawn(time)
      const rest = time % 45 > 39 && time < 270
      spawnDue = time + (rand(0.82, 1.18) * (rest ? 2.4 : 1)) / (0.74 + 1.95 * (time / 300) ** 1.4)
    }
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i]
      const dx = player.x - e.x,
        dy = player.y - e.y,
        d = hypot(dx, dy)
      if (d > 1100) {
        removeEnemy(e)
        spawn(time)
        continue
      }
      if (e.rise > 0) {
        e.rise -= dt
        const emerged = min(1, max(0, 1 - e.rise / 0.78))
        const h = e.sprite.displayHeight
        e.sprite
          .setVisible(emerged > 0)
          .setPosition(e.x, e.y + (1 - emerged) * h)
          .setCrop(0, 0, 25, Math.ceil(28 * emerged))
        e.mist.setAlpha(0.42 + sin(clock * 10 + e.offset) * 0.19)
        if (random() < dt * 12) burst(e.x + rand(-22, 22), e.y + 24, wood, 2, 80)
        if (e.rise <= 0) {
          e.mist.destroy()
          e.mist = null
          e.hole.destroy()
          e.hole = null
          e.sprite.setCrop()
        }
        continue
      }
      e.stun -= dt
      // Local separation prevents a wave collapsing into a single stacked sprite.
      let sx = 0,
        sy = 0
      for (const other of enemies) {
        if (other === e || other.rise > 0) continue
        const ox = e.x - other.x,
          oy = e.y - other.y
        const rr = e.r + other.r + 9,
          dist2 = ox * ox + oy * oy
        if (dist2 > 0 && dist2 < rr * rr) {
          const repel = (rr / Math.sqrt(dist2) - 1) * 6
          sx += ox * repel
          sy += oy * repel
        }
      }
      const dest = terrain.target(e, player)
      const vx = dest.x - e.x,
        vy = dest.y - e.y
      const speed = e.stun > 0 || d < 35 ? 0 : e.speed / max(1, hypot(vx, vy))
      if (d < 35 && d > 0) {
        sx -= ((dx * (35 - d)) / d) * 10
        sy -= ((dy * (35 - d)) / d) * 10
      }
      terrain.move(e, (vx * speed + sx + e.vx) * dt, (vy * speed + sy + e.vy) * dt)
      e.vx *= Math.exp(-10 * dt)
      e.vy *= Math.exp(-10 * dt)
      const stride = sin(clock * e.speed * 0.079 + e.offset)
      e.sprite
        .setTexture('opg-' + e.type + Math.round(stride))
        .setPosition(e.x, e.y - abs(stride) * 3)
        .setDepth(e.y)
        .setFlipX(dx < 0)
        .setAlpha(e.stun > 0 ? 0.66 : 1)
      e.shade.setPosition(e.x, e.y + e.sprite.displayHeight * 0.38)
      if (d < player.r + e.r + 10 && immune <= 0 && e.stun <= 0) {
        player.hp = max(0, player.hp - (e.type === 'guard' ? 16 : e.type === 'swift' ? 8 : 11))
        immune = 1.06
        // A hit makes room to escape even when surrounded by a crowd.
        for (const other of enemies) {
          const ox = other.x - player.x,
            oy = other.y - player.y,
            dist = hypot(ox, oy)
          if (dist > 105 || other.rise > 0) continue
          other.stun = 0.32
          const shove = (740 - 3 * dist) / max(1, dist)
          other.vx = ox * shove
          other.vy = oy * shove
        }
        scene.cameras.main.shake(130, 0.006, true)
        sfx('hurt')
        burst(player.x, player.y, [0xff5545, 0xdd313c, 0xa61c33], 17, 205)
      }
    }
  }
  function update(dt, time, input) {
    clock = time
    updateHero(dt, input)
    collect(dt)
    updateHorde(dt, time)
    renderFx(dt)
  }

  terrain.flood(player)
  spawn(0, -0.25, 285)
  spawn(0, 2.6, 380)
  spawn(0, -2, 335)
  return game
}

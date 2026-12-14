// Low-resolution dynamic light buffer. Multiply keeps painted detail in shadows,
// while a separate additive pass lifts flame cores above the ambient light.
export function night(scene, world) {
  const layer = (name, mode, depth) => {
    const tex = scene.textures.exists(name)
      ? scene.textures.get(name)
      : scene.textures.createCanvas(name, 360, 225)
    scene.add
      .image(0, 0, name)
      .setScrollFactor(0)
      .setOrigin(0)
      .setScale(4)
      .setDepth(depth)
      .setBlendMode(mode)
    return tex.context
  }
  const light = layer('night', 'MULTIPLY', 7100),
    air = layer('air', 'ADD', 7200)
  function pool(ctx, x, y, r, color) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, color)
    g.addColorStop(1, 'transparent')
    ctx.fillStyle = g
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r)
  }
  const fog = document.createElement('canvas')
  fog.width = 512
  fog.height = 280
  for (let i = 0; i < 115; i++) {
    let x = Math.random() * 512,
      y = Math.random() * 280
    for (let dx of [-512, 0, 512])
      for (let dy of [-280, 0, 280])
        pool(fog.getContext('2d'), x + dx, y + dy, 12 + Math.random() * 36, '#9ccaff1c')
  }
  return (time, player) => {
    const cam = scene.cameras.main
    const sx = cam.scrollX / 4,
      sy = cam.scrollY / 4
    const x = player.x / 4 - sx,
      y = player.y / 4 - sy
    const t = time / 300,
      dawn = t * t * t
    light.fillStyle = 'rgb(' + [85 + 170 * dawn, 116 + 139 * dawn, 173 + 68 * dawn].map(Math.floor) + ')'
    light.fillRect(0, 0, 360, 225)
    air.clearRect(0, 0, 360, 225)
    for (const win of world.windows) {
      let u = win.x / 4 - sx,
        v = win.y / 4 - sy
      if (u < -25 || v < -25 || u > 385 || v > 250) continue
      pool(light, u, v, 24, '#ffdb99')
      pool(air, u, v, 16, '#ff8b273e')
    }
    for (const torch of world.torches) {
      let u = torch.x / 4 - sx,
        v = torch.y / 4 - sy
      if (u < -65 || v < -65 || u > 425 || v > 290) continue
      const f = Math.sin(time * 9 + torch.y) + Math.sin(time * 17 + torch.x)
      pool(light, u, v, 65 + f * 2, '#ffce75')
      pool(light, u, v, 27 + f, '#ffecb4')
      pool(air, u, v, 42 + f, '#ff7b203c')
      pool(air, u, v, 14 + f, '#ff81247f')
      for (let i = 0; i < 5; i++) {
        let h = (time * 9 + 4 * i + torch.x) % 20
        air.fillStyle = '#ffb642'
        air.fillRect(Math.floor(u + Math.sin(i + h * 0.42) * 2), Math.floor(v - h), 1, 1)
      }
    }
    if (player.flashlight) {
      // A soft core plus a directional spill with a defined edge.
      air.save()
      air.translate(x, y)
      air.rotate(player.angle)
      const beam = air.createLinearGradient(0, 0, 165, 0)
      beam.addColorStop(0, '#fffbd300')
      beam.addColorStop(0.27, '#fffbd322')
      beam.addColorStop(0.78, '#ffeaaa15')
      beam.addColorStop(1, '#ffeaaa00')
      air.fillStyle = beam
      air.beginPath()
      air.moveTo(5, 0)
      air.lineTo(165, -59)
      air.lineTo(165, 59)
      air.fill()
      air.restore()
      for (let i = 1; i <= 10; i++) {
        let u = x + Math.cos(player.angle) * i * 12,
          v = y + Math.sin(player.angle) * i * 12
        pool(light, u, v, 9 + i * 4, '#fff9d4a0')
        pool(air, u, v, 9 + i * 4, '#f5edb511')
      }
    }
    pool(light, x, y, 75, '#c5ddff')
    pool(light, x, y, 31, '#fffff5')
    for (let i = 1; i <= 2; i++) {
      const u = Math.floor((((time * 4 * i - sx * (1 + i * 0.3)) % 512) + 512) % 512)
      const v = Math.floor((((time * i - sy * (1 + i * 0.25)) % 280) + 280) % 280)
      air.globalAlpha = 0.38 - i * 0.06
      for (let dx of [u - 512, u]) for (let dy of [v - 280, v]) air.drawImage(fog, dx, dy)
    }
    air.globalAlpha = 1
    if (t > 0.58) pool(air, 280, 0, 420, 'rgba(255,161,77,' + (t - 0.58) * 0.6 + ')')
  }
}

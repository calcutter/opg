const WIDTH = 720;
const HEIGHT = 450;
const SCALE = 2;
const NIGHT = [16, 25, 49];
const EARLY = [37, 28, 48];

export class Lighting {
  constructor(scene, torches) {
    this.scene = scene;
    this.torches = torches;
    this.frame = 0;
    const textures = scene.textures;
    this.texture = textures.get('illumination');
    if (!textures.exists('illumination')) this.texture = textures.createCanvas('illumination', WIDTH, HEIGHT);
    this.ctx = this.texture.context;
    this.surface = scene.add.image(0, 0, 'illumination').setOrigin(0).setDisplaySize(WIDTH * SCALE, HEIGHT * SCALE)
      .setScrollFactor(0).setDepth(90);
    this.fogs = [];
    for (let layer = 0; layer < 2; layer++) {
      const key = `fog-${layer}`;
      if (!textures.exists(key)) {
        const mist = textures.createCanvas(key, 960, 512);
        const ctx = mist.context;
        const anchors = layer === 0 ?
          [[190, 120, 160], [440, 355, 200], [788, 245, 155], [627, 96, 132]] :
          [[330, 150, 195], [723, 340, 160], [115, 335, 101]];
        for (const [x, y, size] of anchors) {
          ctx.save();
          ctx.translate(x, y);
          ctx.scale(1.16, .30);
          const gradient = ctx.createRadialGradient(0, 0, 4, 0, 0, size);
          gradient.addColorStop(0, layer ? '#9bb6ba3c' : '#8daca944');
          gradient.addColorStop(.62, '#94b2ac18');
          gradient.addColorStop(1, '#94b2ac00');
          ctx.fillStyle = gradient;
          ctx.fillRect(-size, -size, size * 2, size * 2);
          ctx.restore();
        }
        mist.refresh();
      }
      this.fogs.push(scene.add.tileSprite(0, 0, 1440, 900, key).setOrigin(0)
        .setScrollFactor(0).setDepth(72 + layer).setAlpha(layer ? .54 : .60));
    }
  }

  draw(combat, time) {
    const { scrollX, scrollY } = this.scene.cameras.main;
    this.fogs.forEach((fog, layer) => {
      fog.setTilePosition(scrollX * (.38 + .37 * layer) + time * (.011 + .016 * layer),
        scrollY * (.43 + .39 * layer) + time * (.002 - .005 * layer));
    });
    if (this.frame++ % 2) return;
    const ctx = this.ctx;
    const dawn = Math.min(1, Math.max(0, (combat.elapsed - 174_000) / 126_000));
    const rise = dawn * dawn * (3 - 2 * dawn);
    const x = (combat.player.x - scrollX) / SCALE;
    const y = (combat.player.y - scrollY) / SCALE;

    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    const rgb = NIGHT.map((channel, i) => Math.round(channel + (EARLY[i] - channel) * rise));
    ctx.fillStyle = `rgba(${rgb.join(',')},${.76 - .66 * rise})`;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    const vignette = ctx.createRadialGradient(WIDTH / 2, HEIGHT / 2, 155, WIDTH / 2, HEIGHT / 2, WIDTH * .62);
    vignette.addColorStop(0, '#060b1400');
    vignette.addColorStop(1, `rgba(3,8,15,${.51 - .35 * rise})`);
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    const flare = combat.elapsed < combat.shotUntil;
    const visible = [];
    for (const [index, torch] of this.torches.entries()) {
      const sx = (torch.x - scrollX) / SCALE;
      const sy = (torch.y - scrollY) / SCALE;
      const radius = (torch.radius || 235) / SCALE;
      if (sx + radius < 0 || sy + radius < 0 || sx - radius > WIDTH || sy - radius > HEIGHT) continue;
      const strength = 1 + Math.sin(time * .011 + index * 2.7) * .047 + Math.sin(time * .031 + index) * .023;
      visible.push([sx, sy, radius * strength]);
    }
    ctx.globalCompositeOperation = 'destination-out';
    this.radial(x, y, 106, ['#000f','#000e','#0007','#0000']);
    for (const [sx, sy, radius] of visible) this.radial(sx, sy, radius, ['#000f','#000d','#0005','#0000']);
    if (combat.flashlight) this.beam(x, y, combat.aimAngle);
    const mx = x + Math.cos(combat.aimAngle) * 18;
    const my = y + Math.sin(combat.aimAngle) * 18;
    if (flare) this.radial(mx, my, combat.shotWeapon === 'shotgun' ? 105 : 75, ['#000f','#000c','#0005','#0000']);

    ctx.globalCompositeOperation = 'source-over';
    for (const [sx, sy, radius] of visible) {
      this.radial(sx, sy, radius * .73, ['#ffd5846c','#ffaa4330','#e9932d13','#e9932d00']);
    }
    if (flare) this.radial(mx, my, 66, ['#ffdc9b87','#ffbd7057','#ef973126','#ef973100']);
    if (rise > 0) {
      const horizon = ctx.createLinearGradient(0, 0, 0, HEIGHT);
      horizon.addColorStop(0, `rgba(237,163,98,${rise * .25})`);
      horizon.addColorStop(1, 'rgba(230,156,97,0)');
      ctx.fillStyle = horizon;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }
    if (combat.elapsed < combat.damageUntil) {
      const hit = ctx.createRadialGradient(WIDTH / 2, HEIGHT / 2, 104, WIDTH / 2, HEIGHT / 2, WIDTH / 2);
      hit.addColorStop(0, '#b12d1d00');
      hit.addColorStop(1, `rgba(187,53,36,${Math.min(.52, (combat.damageUntil - combat.elapsed) / 490)})`);
      ctx.fillStyle = hit;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }
    this.texture.refresh();
  }

  radial(x, y, radius, colors) {
    const glow = this.ctx.createRadialGradient(x, y, 0, x, y, radius);
    colors.forEach((color, index) => glow.addColorStop([0, .25, .60, 1][index], color));
    this.ctx.fillStyle = glow;
    this.ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  beam(x, y, angle) {
    const ctx = this.ctx;
    const reach = 325;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const falloff = ctx.createLinearGradient(0, 0, reach, 0);
    falloff.addColorStop(0, '#000c');
    falloff.addColorStop(.24, '#000b');
    falloff.addColorStop(.66, '#0007');
    falloff.addColorStop(1, '#0000');
    ctx.fillStyle = falloff;
    for (const spread of [.25, .37, .49]) {
      ctx.globalAlpha = .58;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, reach, -spread, spread);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}

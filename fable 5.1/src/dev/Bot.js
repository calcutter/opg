import Phaser from 'phaser';
import { WEAPONS } from '../config.js';

/**
 * Dev autopilot (?bot=1). Produces an input object for Player.update so the
 * whole game loop can be exercised unattended: hunts enemies, kites with guns,
 * breaks crates, grabs pickups. Not used in normal play.
 */
export default class Bot {
  constructor(scene) {
    this.scene = scene;
    this.input = { moveX: 0, moveY: 0, aimAngle: 0, aimActive: true, firing: false };
    this.wander = 0;
    this.wanderT = 0;
    this.stuckT = 0;
    this.lastX = 0; this.lastY = 0;
    this.flashT = 0;
  }

  nearest(group, filter) {
    const p = this.scene.player;
    let best = null, bd = Infinity;
    const kids = group ? group.getChildren() : [];
    for (let i = 0; i < kids.length; i++) {
      const o = kids[i];
      if (!o.active || (filter && !filter(o))) continue;
      const d = Phaser.Math.Distance.Between(p.x, p.y, o.x, o.y);
      if (d < bd) { bd = d; best = o; }
    }
    return { obj: best, dist: bd };
  }

  compute(dt) {
    const s = this.scene, p = s.player, inp = this.input;
    this.wanderT -= dt;
    if (this.wanderT <= 0) { this.wanderT = 1500 + Math.random() * 1500; this.wander = Math.random() * Math.PI * 2; }

    // stuck detection -> change wander direction
    this.stuckT += dt;
    if (this.stuckT > 1200) {
      if (Phaser.Math.Distance.Between(p.x, p.y, this.lastX, this.lastY) < 20) this.wander += Math.PI * (0.5 + Math.random());
      this.lastX = p.x; this.lastY = p.y; this.stuckT = 0;
    }

    const e = this.nearest(s.enemies, (o) => !o.rising && !o.dead);
    const pk = this.nearest(s.pickups);
    const cr = this.nearest(s.crates);
    const hasGun = p.ammo.handgun > 0 || p.ammo.shotgun > 0;

    // prefer best weapon available
    if (p.weapon === 'shovel' && hasGun) p.nextWeapon();
    if (p.weapon === 'handgun' && p.ammo.shotgun > 0 && e.dist < 220) p.switchWeapon('shotgun');
    if (p.weapon === 'shotgun' && p.ammo.handgun > 0 && e.dist > 320) p.switchWeapon('handgun');

    if (p.hasFlashlight && !p.flashlightOn) p.toggleFlashlight();

    let mx = 0, my = 0;
    inp.firing = false;
    if (e.obj && e.dist < 650) {
      const a = Phaser.Math.Angle.Between(p.x, p.y, e.obj.x, e.obj.y);
      inp.aimAngle = a;
      const cfg = WEAPONS[p.weapon];
      if (p.weapon === 'shovel') {
        inp.firing = e.dist < cfg.range - 6;
        const want = 50;
        const k = e.dist > want ? 1 : -1;
        mx = Math.cos(a) * k; my = Math.sin(a) * k;
        // circle a bit so we don't get surrounded
        mx += -Math.sin(a) * 0.4; my += Math.cos(a) * 0.4;
      } else {
        inp.firing = e.dist < (p.weapon === 'shotgun' ? cfg.range - 20 : 520);
        const want = p.weapon === 'shotgun' ? 170 : 260;
        if (e.dist < want - 40) { mx = -Math.cos(a); my = -Math.sin(a); }
        else if (e.dist > want + 80) { mx = Math.cos(a) * 0.6; my = Math.sin(a) * 0.6; }
        mx += -Math.sin(a) * 0.5; my += Math.cos(a) * 0.5;
      }
    } else if (pk.obj && pk.dist < 500) {
      const a = Phaser.Math.Angle.Between(p.x, p.y, pk.obj.x, pk.obj.y);
      mx = Math.cos(a); my = Math.sin(a); inp.aimAngle = a;
    } else if (cr.obj && cr.dist < 900) {
      const a = Phaser.Math.Angle.Between(p.x, p.y, cr.obj.x, cr.obj.y);
      inp.aimAngle = a;
      if (cr.dist > 54) { mx = Math.cos(a); my = Math.sin(a); }
      inp.firing = cr.dist < (p.weapon === 'shovel' ? WEAPONS.shovel.range - 4 : 400);
    } else {
      mx = Math.cos(this.wander); my = Math.sin(this.wander); inp.aimAngle = this.wander;
    }
    const len = Math.hypot(mx, my) || 1;
    inp.moveX = mx / len; inp.moveY = my / len;
    return inp;
  }
}

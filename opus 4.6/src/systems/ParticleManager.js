export class ParticleManager {
  constructor(scene) {
    this.scene = scene;
  }

  muzzleFlash(x, y) {
    this.burst(x, y, 'particle_yellow', 5, { speed: 100, lifespan: 100, scale: { start: 1, end: 0 } });
    this.burst(x, y, 'particle_orange', 3, { speed: 60, lifespan: 80, scale: { start: 0.8, end: 0 } });
  }

  bloodSplat(x, y) {
    this.burst(x, y, 'particle_red', 8, { speed: 120, lifespan: 300, scale: { start: 1, end: 0.3 }, gravityY: 100 });
  }

  enemyDeath(x, y) {
    this.burst(x, y, 'particle_green', 12, { speed: 150, lifespan: 500, scale: { start: 1.2, end: 0 } });
    this.burst(x, y, 'particle_gray', 6, { speed: 80, lifespan: 400, scale: { start: 0.8, end: 0 } });
  }

  crateBreak(x, y) {
    this.burst(x, y, 'particle_brown', 15, { speed: 180, lifespan: 400, scale: { start: 1, end: 0 }, gravityY: 200 });
    this.burst(x, y, 'particle_yellow', 5, { speed: 100, lifespan: 200, scale: { start: 0.5, end: 0 } });
  }

  pickupEffect(x, y) {
    this.burst(x, y, 'particle_white', 10, { speed: 100, lifespan: 300, scale: { start: 0.8, end: 0 } });
    this.burst(x, y, 'particle_spark', 5, { speed: 150, lifespan: 200, scale: { start: 1, end: 0 } });
  }

  burst(x, y, texture, count, config) {
    const particles = [];
    for (let i = 0; i < count; i++) {
      const p = this.scene.add.image(x, y, texture);
      p.setDepth(30);
      const angle = Math.random() * Math.PI * 2;
      const speed = (config.speed || 100) * (0.5 + Math.random() * 0.5);
      const lifespan = config.lifespan || 300;

      const startScale = config.scale ? config.scale.start : 1;
      const endScale = config.scale ? config.scale.end : 0;
      p.setScale(startScale);

      this.scene.tweens.add({
        targets: p,
        x: x + Math.cos(angle) * speed * (lifespan / 1000) * 2,
        y: y + Math.sin(angle) * speed * (lifespan / 1000) * 2 + (config.gravityY || 0) * (lifespan / 1000),
        scaleX: endScale,
        scaleY: endScale,
        alpha: 0,
        duration: lifespan,
        ease: 'Power2',
        onComplete: () => p.destroy(),
      });

      particles.push(p);
    }
    return particles;
  }

  torchFlicker(x, y) {
    const p = this.scene.add.image(
      x + (Math.random() - 0.5) * 4,
      y - 4 + (Math.random() - 0.5) * 2,
      'particle_orange'
    );
    p.setDepth(30);
    p.setScale(0.5 + Math.random() * 0.5);
    this.scene.tweens.add({
      targets: p,
      y: p.y - 8 - Math.random() * 4,
      alpha: 0,
      scaleX: 0,
      scaleY: 0,
      duration: 300 + Math.random() * 200,
      onComplete: () => p.destroy(),
    });
  }
}

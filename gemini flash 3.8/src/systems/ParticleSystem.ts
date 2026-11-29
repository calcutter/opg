export class ParticleSystem {
  private scene: Phaser.Scene;
  private bloodEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private boneEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private woodEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private sparkEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private smokeEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private dirtEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private emberEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.createEmitters();
  }

  private createEmitters() {
    this.bloodEmitter = this.scene.add.particles(0, 0, 'p_blood', {
      lifespan: { min: 250, max: 550 },
      speed: { min: 40, max: 180 },
      scale: { start: 1.2, end: 0.2 },
      alpha: { start: 1, end: 0 },
      emitting: false,
    });
    this.bloodEmitter.setDepth(15);

    this.boneEmitter = this.scene.add.particles(0, 0, 'p_bone', {
      lifespan: { min: 300, max: 600 },
      speed: { min: 60, max: 220 },
      rotate: { min: 0, max: 360 },
      scale: { start: 1.4, end: 0.3 },
      alpha: { start: 1, end: 0 },
      emitting: false,
    });
    this.boneEmitter.setDepth(15);

    this.woodEmitter = this.scene.add.particles(0, 0, 'p_wood', {
      lifespan: { min: 350, max: 700 },
      speed: { min: 50, max: 200 },
      rotate: { min: 0, max: 360 },
      scale: { start: 1.5, end: 0.4 },
      alpha: { start: 1, end: 0 },
      emitting: false,
    });
    this.woodEmitter.setDepth(15);

    this.sparkEmitter = this.scene.add.particles(0, 0, 'p_spark', {
      lifespan: { min: 120, max: 280 },
      speed: { min: 80, max: 260 },
      scale: { start: 1.2, end: 0.1 },
      alpha: { start: 1, end: 0 },
      blendMode: 'ADD',
      emitting: false,
    });
    this.sparkEmitter.setDepth(25);

    this.smokeEmitter = this.scene.add.particles(0, 0, 'p_smoke', {
      lifespan: { min: 400, max: 900 },
      speed: { min: 20, max: 60 },
      scale: { start: 0.6, end: 1.8 },
      alpha: { start: 0.6, end: 0 },
      emitting: false,
    });
    this.smokeEmitter.setDepth(20);

    this.dirtEmitter = this.scene.add.particles(0, 0, 'p_dirt', {
      lifespan: { min: 400, max: 800 },
      speed: { min: 40, max: 150 },
      scale: { start: 1.3, end: 0.2 },
      alpha: { start: 1, end: 0 },
      emitting: false,
    });
    this.dirtEmitter.setDepth(12);

    this.emberEmitter = this.scene.add.particles(0, 0, 'p_ember', {
      lifespan: { min: 600, max: 1400 },
      speed: { min: 15, max: 45 },
      scale: { start: 0.9, end: 0.1 },
      alpha: { start: 0.9, end: 0 },
      blendMode: 'ADD',
      gravityY: -20,
      emitting: false,
    });
    this.emberEmitter.setDepth(25);
  }

  public emitBlood(x: number, y: number, count: number = 8) {
    this.bloodEmitter.explode(count, x, y);
  }

  public emitBone(x: number, y: number, count: number = 8) {
    this.boneEmitter.explode(count, x, y);
  }

  public emitWood(x: number, y: number, count: number = 10) {
    this.woodEmitter.explode(count, x, y);
  }

  public emitSparks(x: number, y: number, count: number = 6) {
    this.sparkEmitter.explode(count, x, y);
  }

  public emitSmoke(x: number, y: number, count: number = 4) {
    this.smokeEmitter.explode(count, x, y);
  }

  public emitDirt(x: number, y: number, count: number = 12) {
    this.dirtEmitter.explode(count, x, y);
  }

  public emitEmbers(x: number, y: number, count: number = 2) {
    this.emberEmitter.explode(count, x, y);
  }

  public showDamageText(x: number, y: number, damage: number, isCritical: boolean = false) {
    const text = this.scene.add.text(x, y - 10, `${Math.round(damage)}`, {
      fontFamily: 'sans-serif',
      fontSize: isCritical ? '22px' : '16px',
      fontStyle: 'bold',
      color: isCritical ? '#ffcc00' : '#ff4444',
      stroke: '#000000',
      strokeThickness: 3,
    }).setOrigin(0.5).setDepth(40);

    this.scene.tweens.add({
      targets: text,
      y: y - 45,
      alpha: 0,
      scale: isCritical ? 1.3 : 1.0,
      duration: 650,
      ease: 'Power2',
      onComplete: () => text.destroy(),
    });
  }
}

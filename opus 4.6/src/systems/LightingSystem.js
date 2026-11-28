import Phaser from 'phaser';
import {
  MAP_WIDTH, MAP_HEIGHT,
  PLAYER_LIGHT_RADIUS, TORCH_LIGHT_RADIUS,
  FLASHLIGHT_LENGTH, FLASHLIGHT_WIDTH,
  GAME_DURATION, DEPTH
} from '../constants.js';

export class LightingSystem {
  constructor(scene) {
    this.scene = scene;
    this.torchPositions = [];
    this.ambientLight = 0.05;
    this.targetAmbient = 0.05;
    this.lightImg = null;
  }

  create() {
    this._createLightGradient();

    this.rt = this.scene.add.renderTexture(0, 0, MAP_WIDTH, MAP_HEIGHT);
    this.rt.setDepth(DEPTH.LIGHTING);
    this.rt.setBlendMode(Phaser.BlendModes.MULTIPLY);
    this.rt.setScrollFactor(1);
  }

  _createLightGradient() {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.4, 'rgba(255,240,200,0.8)');
    gradient.addColorStop(0.7, 'rgba(255,220,150,0.3)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);

    if (this.scene.textures.exists('__light_grad')) this.scene.textures.remove('__light_grad');
    this.scene.textures.addCanvas('__light_grad', canvas);

    this.lightImg = this.scene.make.image({ key: '__light_grad', add: false });
    this.lightImg.setOrigin(0.5, 0.5);
  }

  addTorch(x, y) {
    this.torchPositions.push({ x, y });
  }

  update(playerX, playerY, playerAngle, hasFlashlight, elapsed) {
    const progress = elapsed / GAME_DURATION;
    this.targetAmbient = Phaser.Math.Linear(0.05, 0.95, Math.pow(progress, 1.5));
    this.ambientLight += (this.targetAmbient - this.ambientLight) * 0.02;

    const r = Math.floor(this.ambientLight * 255);
    const g = Math.floor(this.ambientLight * 255);
    const b = Math.floor(this.ambientLight * (progress > 0.6 ? 255 : 200));
    const dawnTintR = progress > 0.5 ? Math.floor((progress - 0.5) * 2 * 60) : 0;
    const dawnTintG = progress > 0.7 ? Math.floor((progress - 0.7) * 3.33 * 30) : 0;

    const fr = Math.min(255, r + dawnTintR);
    const fg = Math.min(255, g + dawnTintG);
    const fb = b;
    const color = (fr << 16) | (fg << 8) | fb;
    this.rt.fill(color, 1);

    this.drawLight(playerX, playerY, PLAYER_LIGHT_RADIUS * 2.5);

    if (hasFlashlight) {
      this.drawFlashlight(playerX, playerY, playerAngle);
    }

    const cam = this.scene.cameras.main;
    for (const torch of this.torchPositions) {
      const dx = torch.x - cam.scrollX;
      const dy = torch.y - cam.scrollY;
      if (dx > -300 && dx < cam.width + 300 && dy > -300 && dy < cam.height + 300) {
        const flicker = 0.9 + Math.random() * 0.2;
        this.drawLight(torch.x, torch.y, TORCH_LIGHT_RADIUS * flicker * 2);
      }
    }
  }

  drawLight(x, y, size) {
    this.lightImg.setPosition(x, y);
    this.lightImg.setScale(size / 256);
    this.rt.draw(this.lightImg);
  }

  drawFlashlight(x, y, angle) {
    const length = FLASHLIGHT_LENGTH;
    const width = length * FLASHLIGHT_WIDTH;

    const gfx = this.scene.make.graphics({ add: false });
    gfx.fillStyle(0xffffff, 0.8);
    gfx.beginPath();

    const halfAngle = Math.atan2(width / 2, length);
    gfx.moveTo(x, y);
    gfx.lineTo(
      x + Math.cos(angle - halfAngle) * length,
      y + Math.sin(angle - halfAngle) * length
    );
    gfx.lineTo(
      x + Math.cos(angle + halfAngle) * length,
      y + Math.sin(angle + halfAngle) * length
    );
    gfx.closePath();
    gfx.fillPath();

    this.rt.draw(gfx);
    gfx.destroy();
  }

  destroy() {
    if (this.rt) this.rt.destroy();
    if (this.lightImg) this.lightImg.destroy();
  }
}

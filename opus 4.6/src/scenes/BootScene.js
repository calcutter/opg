import Phaser from 'phaser';
import { generateAllAssets } from '../assets/AssetGenerator.js';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload() {
    const w = this.cameras.main.width;
    const h = this.cameras.main.height;

    const bg = this.add.rectangle(w / 2, h / 2, w, h, 0x000000);
    const bar = this.add.rectangle(w / 2, h / 2, 0, 30, 0x44aa44);
    const barBg = this.add.rectangle(w / 2, h / 2, 304, 34, 0x222222);
    barBg.setStrokeStyle(2, 0x44aa44);
    bar.setOrigin(0, 0.5);
    bar.x = w / 2 - 150;

    const title = this.add.text(w / 2, h / 2 - 60, 'OPG', {
      fontSize: '48px', fontFamily: 'monospace', color: '#44aa44',
    }).setOrigin(0.5);

    const loading = this.add.text(w / 2, h / 2 + 40, 'Generating assets...', {
      fontSize: '16px', fontFamily: 'monospace', color: '#888',
    }).setOrigin(0.5);

    this.loadBar = bar;
    this.loadBarWidth = 300;
  }

  create() {
    generateAllAssets(this);

    this.loadBar.width = this.loadBarWidth;

    this.time.delayedCall(200, () => {
      this.scene.start('Menu');
    });
  }
}

import Phaser from 'phaser';
import { queueAll, registerFontsAndAnims } from '../core/Assets';

export class PreloadScene extends Phaser.Scene {
  constructor() { super('PreloadScene'); }

  preload(): void {
    const bar = document.getElementById('bootbar');
    this.load.on('progress', (p: number) => {
      if (bar) bar.style.width = `${Math.max(8, Math.round(p * 100))}%`;
    });
    this.load.on('loaderror', (file: Phaser.Loader.File) => {
      console.warn('[OPG] asset failed to load:', file.key, file.url);
    });
    queueAll(this.load);
  }

  create(): void {
    registerFontsAndAnims(this);
    const boot = document.getElementById('boot');
    if (boot) {
      boot.classList.add('hidden');
      window.setTimeout(() => boot.remove(), 600);
    }
    this.scene.start('MenuScene');
  }
}

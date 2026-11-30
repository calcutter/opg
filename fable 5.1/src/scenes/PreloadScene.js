import Phaser from 'phaser';
import { TEX, SFX, MUSIC, GAME_W, GAME_H } from '../config.js';
import { FLAGS, loadDevScene } from '../main.js';

/**
 * Loads every asset in the manifest. Any texture that fails to load gets a
 * generated placeholder of the correct size so systems can be developed before
 * the art exists. Missing audio is simply skipped (AudioManager guards plays).
 */
export default class PreloadScene extends Phaser.Scene {
  constructor() { super('Preload'); this.missing = new Set(); }

  preload() {
    const w = GAME_W, h = GAME_H;
    const g = this.add.graphics();
    const txt = this.add.text(w / 2, h / 2 + 50, 'Loading...', { fontFamily: 'Georgia, serif', fontSize: 28, color: '#d8d0b8' }).setOrigin(0.5);
    this.load.on('progress', (p) => {
      g.clear();
      g.fillStyle(0x222838, 1).fillRect(w / 2 - 240, h / 2 - 10, 480, 20);
      g.fillStyle(0xe0a040, 1).fillRect(w / 2 - 240, h / 2 - 10, 480 * p, 20);
    });
    this.load.on('loaderror', (file) => { this.missing.add(file.key); });
    this.load.on('complete', () => { g.destroy(); txt.destroy(); });

    this.load.setPath('assets/textures/');
    for (const [key, t] of Object.entries(TEX)) {
      if (t.frameW) this.load.spritesheet(key, t.file, { frameWidth: t.frameW, frameHeight: t.frameH });
      else this.load.image(key, t.file);
    }
    this.load.setPath('assets/audio/');
    for (const [key, base] of Object.entries({ ...SFX, ...MUSIC })) {
      this.load.audio(key, [`${base}.ogg`, `${base}.mp3`]);
    }
    this.load.setPath('');
  }

  create() {
    this.makePlaceholders();
    if (this.missing.size) console.warn('[opg] placeholders generated for missing assets:', [...this.missing]);
    if (FLAGS.dev) {
      loadDevScene(FLAGS.dev).then((key) => this.scene.start(key || 'Menu'));
    } else if (FLAGS.skipmenu) {
      this.scene.start('Game');
    } else {
      this.scene.start('Menu');
    }
  }

  makePlaceholders() {
    for (const [key, t] of Object.entries(TEX)) {
      if (this.textures.exists(key) && !this.missing.has(key)) continue;
      if (this.textures.exists(key)) this.textures.remove(key);
      const canvas = document.createElement('canvas');
      canvas.width = t.w; canvas.height = t.h;
      const ctx = canvas.getContext('2d');
      const hue = (Array.from(key).reduce((a, c) => a + c.charCodeAt(0), 0) * 37) % 360;
      const fw = t.frameW || t.w, fh = t.frameH || t.h;
      for (let y = 0; y < t.h; y += fh) for (let x = 0; x < t.w; x += fw) {
        ctx.fillStyle = `hsla(${(hue + (x / fw) * 23) % 360}, 55%, 45%, 0.9)`;
        ctx.beginPath(); ctx.ellipse(x + fw / 2, y + fh / 2, fw * 0.45, fh * 0.45, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, fw - 2, fh - 2);
        // direction marker: right side brighter (sprites face +x)
        ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillRect(x + fw - Math.max(3, fw * 0.12), y + fh * 0.4, Math.max(3, fw * 0.1), fh * 0.2);
      }
      if (t.w >= 48 && t.h >= 24) {
        ctx.fillStyle = '#fff'; ctx.font = `${Math.max(9, Math.min(16, t.w / 6))}px monospace`; ctx.textAlign = 'center';
        ctx.fillText(key, t.w / 2, t.h / 2 + 5, t.w - 4);
      }
      if (t.frameW) {
        this.textures.addSpriteSheet(key, canvas, { frameWidth: t.frameW, frameHeight: t.frameH });
      } else {
        this.textures.addCanvas(key, canvas);
      }
    }
  }
}

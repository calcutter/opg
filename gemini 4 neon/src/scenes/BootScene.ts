import Phaser from 'phaser';
import { ASSET_KEYS, AUDIO_KEYS, GAME_HEIGHT, GAME_WIDTH } from '../config/constants';
import { audioManager } from '../systems/AudioManager';

interface SpritesheetSpec {
  key: string;
  frameWidth: number;
  frameHeight: number;
}

const SPRITESHEETS: readonly SpritesheetSpec[] = [
  { key: ASSET_KEYS.ZOMBIE_SHEET, frameWidth: 64, frameHeight: 64 },
  { key: ASSET_KEYS.SKELETON_SHEET, frameWidth: 64, frameHeight: 64 },
  { key: ASSET_KEYS.BRUTE_SHEET, frameWidth: 80, frameHeight: 80 },
  { key: ASSET_KEYS.EMERGE_MOUND, frameWidth: 64, frameHeight: 64 },
  { key: ASSET_KEYS.TORCH_SHEET, frameWidth: 48, frameHeight: 48 },
];

const SPRITESHEET_KEYS = new Set<string>(SPRITESHEETS.map((s) => s.key));

export class BootScene extends Phaser.Scene {
  private progressFill!: Phaser.GameObjects.Rectangle;
  private percentText!: Phaser.GameObjects.Text;
  private statusText!: Phaser.GameObjects.Text;

  constructor() {
    super({ key: 'BootScene' });
  }

  public preload(): void {
    this.cameras.main.setBackgroundColor('#06080e');
    this.buildLoadingUI();
    this.bindLoaderEvents();
    this.queueAssets();
  }

  public create(): void {
    this.registerAnimations();
    audioManager.init(this);
    this.scene.start('MainMenuScene');
  }

  private buildLoadingUI(): void {
    const cx = GAME_WIDTH * 0.5;
    const cy = GAME_HEIGHT * 0.5;

    // Subtle radial backdrop glow
    const bgGlow = this.add.graphics();
    bgGlow.fillStyle(0x181c2c, 0.45);
    bgGlow.fillEllipse(cx, cy - 30, 760, 420);
    bgGlow.fillStyle(0xff9a3c, 0.06);
    bgGlow.fillEllipse(cx, cy - 60, 420, 220);

    // Title
    this.add
      .text(cx, cy - 110, 'OPG', {
        fontFamily: '"Georgia", "Times New Roman", serif',
        fontSize: '86px',
        fontStyle: 'bold',
        color: '#ffe0a3',
        stroke: '#2a1608',
        strokeThickness: 8,
        shadow: {
          offsetX: 0,
          offsetY: 0,
          color: '#ff8c24',
          blur: 22,
          fill: true,
        },
      })
      .setOrigin(0.5);

    this.add
      .text(cx, cy - 42, 'SURVIVE UNTIL DAWN', {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#b8c4d9',
        letterSpacing: 6,
      })
      .setOrigin(0.5);

    // Loading bar frame
    const barW = 460;
    const barH = 18;
    const barY = cy + 36;

    this.add
      .rectangle(cx, barY, barW + 8, barH + 8, 0x0d121d, 0.95)
      .setStrokeStyle(2, 0x3b4861, 0.9);

    this.add.rectangle(cx, barY, barW, barH, 0x161d2b, 1);

    this.progressFill = this.add
      .rectangle(cx - barW * 0.5, barY, 0, barH - 4, 0xf2a341, 1)
      .setOrigin(0, 0.5);

    this.percentText = this.add
      .text(cx, barY + 32, '0%', {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: '16px',
        fontStyle: 'bold',
        color: '#f0cfa0',
      })
      .setOrigin(0.5);

    this.statusText = this.add
      .text(cx, barY + 58, 'Preparing mountain village...', {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: '13px',
        color: '#7c8aa3',
      })
      .setOrigin(0.5);
  }

  private bindLoaderEvents(): void {
    const barW = 460;

    this.load.on('progress', (value: number) => {
      const clamped = Phaser.Math.Clamp(value, 0, 1);
      this.progressFill.width = Math.max(0, barW * clamped);
      this.percentText.setText(`${Math.round(clamped * 100)}%`);
    });

    this.load.on('fileprogress', (file: Phaser.Loader.File) => {
      this.statusText.setText(`Loading ${file.key}...`);
    });

    this.load.on('loaderror', (file: Phaser.Loader.File) => {
      // Allow graceful continuation if an optional audio format or asset fails
      console.warn(`[BootScene] Failed to load asset: ${file.key} (${file.url})`);
    });

    this.load.on('complete', () => {
      this.progressFill.width = barW;
      this.percentText.setText('100%');
      this.statusText.setText('Entering the night...');
    });
  }

  private queueAssets(): void {
    // Load spritesheets with exact frame dimensions
    for (const sheet of SPRITESHEETS) {
      this.load.spritesheet(sheet.key, `assets/images/${sheet.key}.png`, {
        frameWidth: sheet.frameWidth,
        frameHeight: sheet.frameHeight,
      });
    }

    // Load all remaining image assets
    const allAssetValues = Object.values(ASSET_KEYS);
    for (const key of allAssetValues) {
      if (SPRITESHEET_KEYS.has(key)) {
        continue;
      }
      this.load.image(key, `assets/images/${key}.png`);
    }

    // Load all audio assets with OGG + MP3 fallback for desktop + iOS WKWebView
    const allAudioValues = Object.values(AUDIO_KEYS);
    for (const key of allAudioValues) {
      this.load.audio(key, [`assets/audio/${key}.ogg`, `assets/audio/${key}.mp3`]);
    }
  }

  private registerAnimations(): void {
    this.createSheetAnim('zombie_walk', ASSET_KEYS.ZOMBIE_SHEET, 8, -1);
    this.createSheetAnim('skeleton_walk', ASSET_KEYS.SKELETON_SHEET, 10, -1);
    this.createSheetAnim('brute_walk', ASSET_KEYS.BRUTE_SHEET, 6, -1);
    this.createSheetAnim('torch_burn', ASSET_KEYS.TORCH_SHEET, 8, -1);
    this.createSheetAnim('emerge_anim', ASSET_KEYS.EMERGE_MOUND, 6, 0);
  }

  private createSheetAnim(
    animKey: string,
    textureKey: string,
    frameRate: number,
    repeat: number
  ): void {
    if (this.anims.exists(animKey) || !this.textures.exists(textureKey)) {
      return;
    }

    const texture = this.textures.get(textureKey);
    const frameCount = Math.max(1, texture.frameTotal - 1);
    this.anims.create({
      key: animKey,
      frames: this.anims.generateFrameNumbers(textureKey, {
        start: 0,
        end: frameCount - 1,
      }),
      frameRate,
      repeat,
    });
  }
}

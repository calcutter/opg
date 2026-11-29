import Phaser from 'phaser';
import { ASSET_KEYS, AUDIO_KEYS, GAME_HEIGHT, GAME_WIDTH } from '../config/constants';
import { audioManager } from '../systems/AudioManager';
import { settingsManager } from '../systems/SettingsManager';

interface TorchGlowEntry {
  halo: Phaser.GameObjects.Image;
  baseAlpha: number;
  baseScale: number;
  phase: number;
}

export class MainMenuScene extends Phaser.Scene {
  private fogBack!: Phaser.GameObjects.TileSprite;
  private fogFront!: Phaser.GameObjects.TileSprite;
  private torchGlows: TorchGlowEntry[] = [];
  private emberEmitter?: Phaser.GameObjects.Particles.ParticleEmitter;
  private titleText?: Phaser.GameObjects.Text;
  private elapsed = 0;

  constructor() {
    super({ key: 'MainMenuScene' });
  }

  public create(): void {
    this.elapsed = 0;
    this.torchGlows = [];
    this.cameras.main.setBackgroundColor('#060911');

    audioManager.init(this);
    audioManager.duckMusic(1.0);
    audioManager.playMusic(AUDIO_KEYS.MUSIC_NIGHT);

    this.buildVillageBackdrop();
    this.buildTitleAndMenu();
    this.buildControlsHint();

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.emberEmitter?.destroy();
      this.emberEmitter = undefined;
      this.torchGlows = [];
    });
  }

  public override update(_time: number, delta: number): void {
    const dtSec = Math.min(0.05, delta / 1000);
    this.elapsed += dtSec;

    if (this.fogBack) {
      this.fogBack.tilePositionX += 16 * dtSec;
      this.fogBack.tilePositionY += 3.5 * dtSec;
    }
    if (this.fogFront) {
      this.fogFront.tilePositionX += 27 * dtSec;
      this.fogFront.tilePositionY -= 5 * dtSec;
    }

    for (let i = 0; i < this.torchGlows.length; i++) {
      const g = this.torchGlows[i];
      const flicker =
        Math.sin(this.elapsed * 6.5 + g.phase) * 0.55 +
        Math.sin(this.elapsed * 14.3 + g.phase * 1.7) * 0.3;
      g.halo.setAlpha(g.baseAlpha + flicker * 0.08);
      g.halo.setScale(g.baseScale * (1 + flicker * 0.05));
    }

    if (this.titleText) {
      const pulse = Math.sin(this.elapsed * 2.1) * 0.015;
      this.titleText.setScale(1 + pulse);
    }
  }

  private buildVillageBackdrop(): void {
    // Rich dark alpine ground gradient
    const bg = this.add.graphics();
    bg.fillGradientStyle(0x070b15, 0x070b15, 0x0f1826, 0x101c28, 1);
    bg.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

    // Subtle cobblestone plaza vignette in center
    bg.fillStyle(0x16202e, 0.55);
    bg.fillEllipse(GAME_WIDTH * 0.5, GAME_HEIGHT * 0.56, 780, 440);
    bg.fillStyle(0x1c2838, 0.35);
    bg.fillEllipse(GAME_WIDTH * 0.5, GAME_HEIGHT * 0.56, 520, 290);

    // Distant mountain-village cottages framing the scene
    const cottages: Array<{ x: number; y: number; key: string; w: number; h: number }> = [
      { x: 215, y: 240, key: ASSET_KEYS.BUILDING_0, w: 210, h: 156 },
      { x: 1215, y: 265, key: ASSET_KEYS.BUILDING_1, w: 250, h: 176 },
      { x: 260, y: 690, key: ASSET_KEYS.BUILDING_2, w: 175, h: 140 },
      { x: 1185, y: 700, key: ASSET_KEYS.BUILDING_0, w: 200, h: 148 },
    ];

    for (const c of cottages) {
      if (this.textures.exists(c.key)) {
        this.add
          .image(c.x, c.y, c.key)
          .setDisplaySize(c.w, c.h)
          .setTint(0x4c5d78)
          .setAlpha(0.75);
      }
    }

    // Perimeter pine trees for atmospheric depth
    const trees: Array<{ x: number; y: number; key: string; scale: number }> = [
      { x: 92, y: 120, key: ASSET_KEYS.TREE_0, scale: 1.25 },
      { x: 370, y: 115, key: ASSET_KEYS.TREE_1, scale: 1.05 },
      { x: 1055, y: 110, key: ASSET_KEYS.TREE_2, scale: 1.1 },
      { x: 1345, y: 145, key: ASSET_KEYS.TREE_0, scale: 1.25 },
      { x: 85, y: 455, key: ASSET_KEYS.TREE_2, scale: 1.2 },
      { x: 1355, y: 485, key: ASSET_KEYS.TREE_1, scale: 1.2 },
      { x: 115, y: 805, key: ASSET_KEYS.TREE_1, scale: 1.3 },
      { x: 430, y: 830, key: ASSET_KEYS.TREE_0, scale: 1.05 },
      { x: 1020, y: 825, key: ASSET_KEYS.TREE_2, scale: 1.1 },
      { x: 1340, y: 810, key: ASSET_KEYS.TREE_0, scale: 1.28 },
    ];

    for (const t of trees) {
      if (this.textures.exists(t.key)) {
        this.add
          .image(t.x, t.y, t.key)
          .setScale(t.scale)
          .setTint(0x3a4d66)
          .setAlpha(0.85);
      }
    }

    // Flickering village torches with warm amber halos
    const torchPositions = [
      { x: 390, y: 330 },
      { x: 1050, y: 330 },
      { x: 390, y: 635 },
      { x: 1050, y: 635 },
    ];

    torchPositions.forEach((pos, idx) => {
      if (this.textures.exists(ASSET_KEYS.PARTICLE_SOFT)) {
        const halo = this.add
          .image(pos.x, pos.y - 6, ASSET_KEYS.PARTICLE_SOFT)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setTint(0xff9233)
          .setScale(7.5)
          .setAlpha(0.28);
        this.torchGlows.push({
          halo,
          baseAlpha: 0.28,
          baseScale: 7.5,
          phase: idx * 1.55,
        });
      }

      if (this.textures.exists(ASSET_KEYS.TORCH_SHEET)) {
        const sprite = this.add.sprite(pos.x, pos.y, ASSET_KEYS.TORCH_SHEET, 0).setScale(1.15);
        if (this.anims.exists('torch_burn')) {
          sprite.play({ key: 'torch_burn', startFrame: idx % 4 });
        }
      }
    });

    // Floating warm embers drifting upward
    if (this.textures.exists(ASSET_KEYS.PARTICLE_SPARK)) {
      this.emberEmitter = this.add.particles(0, 0, ASSET_KEYS.PARTICLE_SPARK, {
        x: { min: 140, max: GAME_WIDTH - 140 },
        y: GAME_HEIGHT + 10,
        lifespan: { min: 3400, max: 6200 },
        speedY: { min: -58, max: -24 },
        speedX: { min: -16, max: 22 },
        scale: { start: 0.85, end: 0.05 },
        alpha: { start: 0.75, end: 0 },
        tint: [0xffb347, 0xff7b29, 0xffe08a],
        blendMode: Phaser.BlendModes.ADD,
        frequency: 170,
        quantity: 1,
      });
    }

    // Layered drifting mountain fog
    if (this.textures.exists(ASSET_KEYS.FOG_0)) {
      this.fogBack = this.add
        .tileSprite(0, 0, GAME_WIDTH, GAME_HEIGHT, ASSET_KEYS.FOG_0)
        .setOrigin(0, 0)
        .setAlpha(0.24)
        .setTint(0x95b2d6);
    }

    if (this.textures.exists(ASSET_KEYS.FOG_1)) {
      this.fogFront = this.add
        .tileSprite(0, 0, GAME_WIDTH, GAME_HEIGHT, ASSET_KEYS.FOG_1)
        .setOrigin(0, 0)
        .setAlpha(0.16)
        .setTint(0xb8cde8);
    }

    // Dark vignette frame around screen edges
    const vignette = this.add.graphics();
    vignette.fillStyle(0x04060b, 0.48);
    vignette.fillRect(0, 0, GAME_WIDTH, 76);
    vignette.fillRect(0, GAME_HEIGHT - 84, GAME_WIDTH, 84);
  }

  private buildTitleAndMenu(): void {
    const cx = GAME_WIDTH * 0.5;

    // Warm halo behind logo
    if (this.textures.exists(ASSET_KEYS.PARTICLE_SOFT)) {
      this.add
        .image(cx, 250, ASSET_KEYS.PARTICLE_SOFT)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setTint(0xff9b38)
        .setScale(10, 4.5)
        .setAlpha(0.2);
    }

    this.titleText = this.add
      .text(cx, 246, 'OPG', {
        fontFamily: '"Georgia", "Times New Roman", serif',
        fontSize: '128px',
        fontStyle: 'bold',
        color: '#ffe5ad',
        stroke: '#2b1506',
        strokeThickness: 10,
        shadow: {
          offsetX: 0,
          offsetY: 6,
          color: '#ff8a24',
          blur: 28,
          fill: true,
        },
      })
      .setOrigin(0.5);

    // Ornamental divider
    this.add.rectangle(cx, 336, 360, 2, 0xe5a44d, 0.7);
    this.add.circle(cx - 186, 336, 4, 0xffd280, 0.9);
    this.add.circle(cx + 186, 336, 4, 0xffd280, 0.9);

    this.add
      .text(cx, 372, 'SURVIVE UNTIL DAWN', {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: '24px',
        fontStyle: 'bold',
        color: '#d8e3f5',
        letterSpacing: 8,
        stroke: '#070a12',
        strokeThickness: 4,
      })
      .setOrigin(0.5);

    this.add
      .text(cx, 412, 'Hold out for 5 minutes in the fog-shrouded alpine village', {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: '15px',
        color: '#93a6c2',
      })
      .setOrigin(0.5);

    // Primary START button
    this.createMenuButton(cx, 520, 320, 68, 'START', true, () => {
      audioManager.playSfx(AUDIO_KEYS.SFX_UI_CLICK);
      this.scene.stop('SettingsScene');
      this.scene.start('GameScene');
      this.scene.launch('HUDScene');
    });

    // Secondary SETTINGS button
    this.createMenuButton(cx, 610, 320, 56, 'SETTINGS', false, () => {
      audioManager.playSfx(AUDIO_KEYS.SFX_UI_CLICK);
      if (!this.scene.isActive('SettingsScene')) {
        this.scene.launch('SettingsScene');
        this.scene.bringToTop('SettingsScene');
      }
    });
  }

  private createMenuButton(
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    primary: boolean,
    onClick: () => void
  ): void {
    const baseFill = primary ? 0x2f2114 : 0x161f2f;
    const hoverFill = primary ? 0x4a321b : 0x233149;
    const strokeColor = primary ? 0xf5ad45 : 0x6b7f9e;
    const textColor = primary ? '#fff2d4' : '#d8e3f5';

    const container = this.add.container(x, y);
    const shadow = this.add.rectangle(0, 5, w + 4, h + 4, 0x020408, 0.55);
    const bg = this.add
      .rectangle(0, 0, w, h, baseFill, 0.96)
      .setStrokeStyle(2, strokeColor, primary ? 0.95 : 0.75)
      .setInteractive({ useHandCursor: true });

    const text = this.add
      .text(0, 0, label, {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: primary ? '26px' : '20px',
        fontStyle: 'bold',
        color: textColor,
        letterSpacing: 5,
      })
      .setOrigin(0.5);

    container.add([shadow, bg, text]);

    bg.on('pointerover', () => {
      bg.setFillStyle(hoverFill, 1);
      bg.setStrokeStyle(2, 0xffcf73, 1);
      text.setColor('#ffffff');
      this.tweens.add({
        targets: container,
        scaleX: 1.03,
        scaleY: 1.03,
        duration: 90,
        ease: 'Quad.Out',
      });
    });

    bg.on('pointerout', () => {
      bg.setFillStyle(baseFill, 0.96);
      bg.setStrokeStyle(2, strokeColor, primary ? 0.95 : 0.75);
      text.setColor(textColor);
      this.tweens.add({
        targets: container,
        scaleX: 1,
        scaleY: 1,
        duration: 90,
        ease: 'Quad.Out',
      });
    });

    bg.on('pointerdown', () => {
      container.setScale(0.97);
      onClick();
    });
  }

  private buildControlsHint(): void {
    const cx = GAME_WIDTH * 0.5;
    const y = GAME_HEIGHT - 42;

    const hint = settingsManager.isDesktop()
      ? 'WASD Move  ·  Mouse Aim / Fire  ·  1 / 2 / 3 Weapons  ·  F Flashlight  ·  Esc Pause'
      : 'Dual Virtual Joysticks Move & Aim/Fire  ·  Tap Weapons & Flashlight';

    this.add
      .rectangle(cx, y, Math.min(GAME_WIDTH - 80, 960), 38, 0x0b101a, 0.75)
      .setStrokeStyle(1, 0x2c3a52, 0.7);

    this.add
      .text(cx, y, hint, {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: '14px',
        color: '#a9b8cf',
        letterSpacing: 1,
      })
      .setOrigin(0.5);
  }
}

import Phaser from 'phaser';
import {
  ASSET_KEYS,
  AUDIO_KEYS,
  GAME_HEIGHT,
  GAME_WIDTH,
  SURVIVE_DURATION_SEC,
} from '../config/constants';
import { audioManager } from '../systems/AudioManager';
import { RunStats } from '../types/game';

function formatTime(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export class EndScene extends Phaser.Scene {
  private stats!: RunStats;
  private emitter?: Phaser.GameObjects.Particles.ParticleEmitter;

  constructor() {
    super({ key: 'EndScene' });
  }

  public init(data?: Partial<RunStats>): void {
    this.stats = {
      victory: Boolean(data?.victory),
      survivedSec: data?.survivedSec ?? 0,
      totalDurationSec: data?.totalDurationSec ?? SURVIVE_DURATION_SEC,
      kills: data?.kills ?? 0,
      zombiesKilled: data?.zombiesKilled ?? 0,
      skeletonsKilled: data?.skeletonsKilled ?? 0,
      cratesBroken: data?.cratesBroken ?? 0,
      foundFlashlight: Boolean(data?.foundFlashlight),
    };
  }

  public create(): void {
    const victory = this.stats.victory;
    const cx = GAME_WIDTH * 0.5;

    audioManager.duckMusic(0.75);

    this.buildBackdrop(victory);
    this.buildHeader(cx, victory);
    this.buildStatsCard(cx, victory);
    this.buildButtons(cx, victory);

    this.cameras.main.fadeIn(450, 6, 8, 14);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.emitter?.destroy();
      this.emitter = undefined;
    });
  }

  private buildBackdrop(victory: boolean): void {
    const bg = this.add.graphics();
    if (victory) {
      // Warm golden alpine sunrise gradient
      bg.fillGradientStyle(0x1f2847, 0x2a2f4f, 0x8f4c24, 0xd48334, 1);
      bg.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

      // Rising sun glow
      if (this.textures.exists(ASSET_KEYS.PARTICLE_SOFT)) {
        this.add
          .image(GAME_WIDTH * 0.5, 220, ASSET_KEYS.PARTICLE_SOFT)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setTint(0xffc966)
          .setScale(16, 8)
          .setAlpha(0.32);
      }

      if (this.textures.exists(ASSET_KEYS.PARTICLE_SPARK)) {
        this.emitter = this.add.particles(0, 0, ASSET_KEYS.PARTICLE_SPARK, {
          x: { min: 100, max: GAME_WIDTH - 100 },
          y: GAME_HEIGHT + 12,
          lifespan: { min: 3200, max: 5600 },
          speedY: { min: -55, max: -22 },
          speedX: { min: -14, max: 14 },
          scale: { start: 0.9, end: 0.05 },
          alpha: { start: 0.8, end: 0 },
          tint: [0xfff2b2, 0xffc857, 0xff9f1c],
          blendMode: Phaser.BlendModes.ADD,
          frequency: 130,
          quantity: 1,
        });
      }
    } else {
      // Deep crimson-midnight gloom
      bg.fillGradientStyle(0x07070d, 0x09060b, 0x24090e, 0x1a070b, 1);
      bg.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

      if (this.textures.exists(ASSET_KEYS.PARTICLE_SOFT)) {
        this.add
          .image(GAME_WIDTH * 0.5, 230, ASSET_KEYS.PARTICLE_SOFT)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setTint(0xb81d24)
          .setScale(14, 6)
          .setAlpha(0.22);
      }
    }
  }

  private buildHeader(cx: number, victory: boolean): void {
    const title = victory ? 'DAWN BREAKS' : 'CONSUMED BY THE NIGHT';
    const subtitle = victory
      ? 'YOU SURVIVED THE NIGHT'
      : 'THE VILLAGE CLAIMED ANOTHER SOUL';

    this.add
      .text(cx, 150, title, {
        fontFamily: '"Georgia", "Times New Roman", serif',
        fontSize: victory ? '74px' : '58px',
        fontStyle: 'bold',
        color: victory ? '#fff3c4' : '#f8b4b4',
        stroke: victory ? '#4a2606' : '#2b060a',
        strokeThickness: 8,
        shadow: {
          offsetX: 0,
          offsetY: 4,
          color: victory ? '#ff9f1c' : '#991b1b',
          blur: 24,
          fill: true,
        },
      })
      .setOrigin(0.5);

    this.add.rectangle(cx, 212, 460, 2, victory ? 0xf5c05b : 0xc93b42, 0.7);

    this.add
      .text(cx, 246, subtitle, {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: '21px',
        fontStyle: 'bold',
        color: victory ? '#fde7b6' : '#d6a5aa',
        letterSpacing: 6,
      })
      .setOrigin(0.5);
  }

  private buildStatsCard(cx: number, victory: boolean): void {
    const cardW = 580;
    const cardH = 330;
    const cardY = 478;

    const borderColor = victory ? 0xe5a94c : 0x8f2d34;
    const cardFill = victory ? 0x121520 : 0x120b10;

    this.add.rectangle(cx + 6, cardY + 8, cardW + 6, cardH + 6, 0x020306, 0.55);
    this.add
      .rectangle(cx, cardY, cardW, cardH, cardFill, 0.9)
      .setStrokeStyle(2, borderColor, 0.88);

    const rows: Array<{ label: string; value: string; accent?: string }> = [
      {
        label: 'TIME SURVIVED',
        value: `${formatTime(this.stats.survivedSec)} / ${formatTime(this.stats.totalDurationSec)}`,
        accent: victory ? '#ffe08a' : '#f5c2c7',
      },
      {
        label: 'TOTAL UNDEAD SLAIN',
        value: `${this.stats.kills}`,
        accent: '#ffffff',
      },
      {
        label: 'ZOMBIES & BRUTES',
        value: `${this.stats.zombiesKilled}`,
      },
      {
        label: 'SKELETONS',
        value: `${this.stats.skeletonsKilled}`,
      },
      {
        label: 'CRATES BROKEN',
        value: `${this.stats.cratesBroken}`,
      },
      {
        label: 'FLASHLIGHT',
        value: this.stats.foundFlashlight ? 'FOUND' : 'NOT FOUND',
        accent: this.stats.foundFlashlight ? '#7ce8ff' : '#8a99ad',
      },
    ];

    const startY = cardY - 118;
    const rowStep = 47;

    rows.forEach((row, idx) => {
      const y = startY + idx * rowStep;

      if (idx > 0) {
        this.add.rectangle(cx, y - rowStep * 0.5, cardW - 68, 1, 0xffffff, 0.08);
      }

      this.add
        .text(cx - cardW * 0.5 + 42, y, row.label, {
          fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
          fontSize: '16px',
          fontStyle: 'bold',
          color: '#a7b4c9',
          letterSpacing: 2,
        })
        .setOrigin(0, 0.5);

      this.add
        .text(cx + cardW * 0.5 - 42, y, row.value, {
          fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
          fontSize: '19px',
          fontStyle: 'bold',
          color: row.accent ?? '#e5ecf7',
        })
        .setOrigin(1, 0.5);
    });
  }

  private buildButtons(cx: number, victory: boolean): void {
    const y = 730;

    this.createActionButton(cx - 155, y, 260, 60, 'PLAY AGAIN', true, victory, () => {
      audioManager.playSfx(AUDIO_KEYS.SFX_UI_CLICK);
      this.scene.start('GameScene');
      this.scene.launch('HUDScene');
    });

    this.createActionButton(cx + 155, y, 260, 60, 'MAIN MENU', false, victory, () => {
      audioManager.playSfx(AUDIO_KEYS.SFX_UI_CLICK);
      this.scene.start('MainMenuScene');
    });
  }

  private createActionButton(
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    primary: boolean,
    victory: boolean,
    onClick: () => void
  ): void {
    const baseFill = primary ? (victory ? 0x3b2711 : 0x3b151a) : 0x141b29;
    const hoverFill = primary ? (victory ? 0x573a18 : 0x571f27) : 0x202c42;
    const stroke = primary ? (victory ? 0xf5b947 : 0xe05259) : 0x5d7294;

    const bg = this.add
      .rectangle(x, y, w, h, baseFill, 0.96)
      .setStrokeStyle(2, stroke, 0.95)
      .setInteractive({ useHandCursor: true });

    const text = this.add
      .text(x, y, label, {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: '20px',
        fontStyle: 'bold',
        color: primary ? '#fff3d6' : '#d8e3f5',
        letterSpacing: 3,
      })
      .setOrigin(0.5);

    bg.on('pointerover', () => {
      bg.setFillStyle(hoverFill, 1);
      text.setColor('#ffffff');
    });
    bg.on('pointerout', () => {
      bg.setFillStyle(baseFill, 0.96);
      text.setColor(primary ? '#fff3d6' : '#d8e3f5');
    });
    bg.on('pointerdown', onClick);
  }
}

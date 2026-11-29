import Phaser from 'phaser';
import { COLORS, DEPTH, FOG } from '../config';
import { audio } from '../core/AudioBus';
import { Native, Platform } from '../core/Platform';
import { SettingsStore } from '../core/Settings';
import { makeButton, label } from '../ui/Widgets';

/**
 * Main menu: the OPG wordmark over a moody animated backdrop (drifting fog, embers, a
 * moon), with Start / Settings / Quit.
 *
 * OWNER: agent A7 — make this the first thing that sells the game. Keep the scene key,
 * the 'GameScene' start call and the SettingsScene handoff.
 */
export class MenuScene extends Phaser.Scene {
  constructor() { super('MenuScene'); }

  create(): void {
    const w = this.scale.width, h = this.scale.height;

    this.add.rectangle(0, 0, w, h, 0x070a12).setOrigin(0, 0);

    // Drifting fog backdrop.
    FOG.layers.forEach((cfg, i) => {
      const ts = this.add.tileSprite(0, 0, w, h, cfg.key)
        .setOrigin(0, 0)
        .setAlpha(cfg.alpha * 1.4)
        .setTint(cfg.tint)
        .setTileScale(cfg.scale, cfg.scale)
        .setBlendMode(Phaser.BlendModes.SCREEN);
      this.tweens.add({
        targets: ts, tilePositionX: 900 + i * 400,
        duration: 70000 - i * 16000, repeat: -1,
      });
    });

    this.add.image(w - 170, 150, 'moon').setAlpha(0.8).setScale(1.2);

    const title = this.add.image(w / 2, h * 0.3, 'title_opg');
    this.tweens.add({
      targets: title, y: title.y - 8, duration: 3600,
      yoyo: true, repeat: -1, ease: 'Sine.InOut',
    });

    const bx = w / 2;
    let by = h * 0.56;
    makeButton(this, bx, by, 'START', { onClick: () => this.start() });
    by += 84;
    makeButton(this, bx, by, 'SETTINGS', { onClick: () => this.scene.start('SettingsScene') });
    if (Native.canQuit) {
      by += 84;
      makeButton(this, bx, by, 'QUIT', { onClick: () => Native.quit() });
    }

    label(this, w / 2, h - 46,
      Platform.useTouchControls
        ? 'LEFT STICK MOVE   RIGHT STICK AIM AND FIRE'
        : 'WASD MOVE   MOUSE AIM   CLICK ATTACK   Q SWAP   F FLASHLIGHT',
      COLORS.uiDim);

    // Embers drifting up.
    this.add.particles(0, h + 20, 'ember', {
      x: { min: 0, max: w },
      lifespan: 7000,
      speedY: { min: -46, max: -16 },
      speedX: { min: -14, max: 14 },
      scale: { start: 1.1, end: 0 },
      alpha: { start: 0.65, end: 0 },
      quantity: 1,
      frequency: 180,
      blendMode: 'ADD',
    }).setDepth(DEPTH.FX);

    audio().playMusic('music_night', 2400);

    if (this.registry.get('wantFullscreen') && Platform.canFullscreen) {
      this.input.once('pointerdown', () => {
        if (SettingsStore.get().fullscreen) Native.setFullscreen(true);
      });
    }

    this.input.keyboard?.once('keydown-ENTER', () => this.start());
  }

  private start(): void {
    this.cameras.main.fadeOut(520, 0, 0, 0);
    this.time.delayedCall(540, () => this.scene.start('GameScene', {}));
  }
}

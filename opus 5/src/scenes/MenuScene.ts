import Phaser from 'phaser';
import { COLORS } from '../config';
import { audio } from '../core/AudioBus';
import { Native, Platform } from '../core/Platform';
import { SettingsStore } from '../core/Settings';
import { Backdrop } from '../ui/Backdrop';
import { makeButton } from '../ui/Widgets';
import { Panel, insets, txt } from '../ui/Theme';
import type { Txt } from '../ui/Theme';

/**
 * Main menu: the OPG wordmark over a moody animated backdrop (drifting fog, embers, a
 * moon, a silhouette treeline), with Start / Settings / Quit.
 *
 * OWNER: agent A7. Keeps the scene key, the 'GameScene' start call and the
 * SettingsScene handoff.
 */
export class MenuScene extends Phaser.Scene {
  private backdrop!: Backdrop;
  private title!: Phaser.GameObjects.Image;
  private titleGlow: Phaser.GameObjects.Image | null = null;
  private buttons: Phaser.GameObjects.Container[] = [];
  private hintPanel!: Panel;
  private hintA!: Txt;
  private hintB!: Txt;
  private version!: Txt;
  private starting = false;

  constructor() { super('MenuScene'); }

  create(): void {
    this.starting = false;
    const w = this.scale.width, h = this.scale.height;

    this.backdrop = new Backdrop(this, 'night');
    this.backdrop.create();

    // Wordmark, with a warm glow behind it.
    if (this.textures.exists('light_soft')) {
      this.titleGlow = this.add.image(0, 0, 'light_soft')
        .setBlendMode(Phaser.BlendModes.ADD)
        .setTint(0xff9a3c).setAlpha(0.3).setScale(7, 3).setDepth(58);
    }
    this.title = this.add.image(0, 0, 'title_opg').setDepth(60);
    this.tweens.add({
      targets: this.title, y: '-=9', duration: 3800,
      yoyo: true, repeat: -1, ease: 'Sine.InOut',
    });

    this.buttons.push(makeButton(this, 0, 0, 'START', {
      width: 360, icon: 'shovel', onClick: () => this.start(),
    }));
    this.buttons.push(makeButton(this, 0, 0, 'SETTINGS', {
      width: 360, icon: 'gear', onClick: () => this.goSettings(),
    }));
    if (Native.canQuit) {
      this.buttons.push(makeButton(this, 0, 0, 'QUIT', {
        width: 360, accent: COLORS.uiDanger, onClick: () => Native.quit(),
      }));
    }
    this.buttons.forEach((b) => b.setDepth(60));

    this.hintPanel = new Panel(this, 0, 0, 760, 74, { alpha: 0.6, studs: false });
    this.hintPanel.setDepth(59);
    const lines = this.hintLines();
    this.hintA = txt(this, 0, 0, lines[0], { size: 'sm', tint: COLORS.uiText, letterSpacing: 2 });
    this.hintB = txt(this, 0, 0, lines[1], { size: 'sm', tint: COLORS.uiDim, letterSpacing: 2 });
    this.hintA.setDepth(60);
    this.hintB.setDepth(60);
    this.version = txt(this, 0, 0, 'SURVIVE UNTIL DAWN', {
      size: 'xs', tint: 0x5b6680, originX: 1,
    });
    this.version.setDepth(60);

    this.layout(w, h);
    this.scale.on('resize', this.onResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off('resize', this.onResize, this);
      this.backdrop.destroy();
    });

    audio().playMusic('music_night', 2400);

    if (this.registry.get('wantFullscreen') && Platform.canFullscreen) {
      this.input.once('pointerdown', () => {
        if (SettingsStore.get().fullscreen) Native.setFullscreen(true);
      });
    }

    this.cameras.main.fadeIn(600, 0, 0, 0);
    (this.buttons[0] as Phaser.GameObjects.Container & { focusMe?: () => void }).focusMe?.();
  }

  private hintLines(): [string, string] {
    return Platform.useTouchControls
      ? ['LEFT STICK MOVE   RIGHT STICK AIM + FIRE', 'BUTTONS SWAP WEAPON, TORCH, PAUSE']
      : ['WASD MOVE   MOUSE AIM   CLICK ATTACK', 'Q SWAP   F TORCH   ESC PAUSE'];
  }

  private onResize(size: Phaser.Structs.Size): void {
    this.layout(size.width, size.height);
  }

  private layout(w: number, h: number): void {
    const ins = insets(this);
    this.backdrop.layout(w, h);

    const maxTitleW = Math.min(w - ins.left - ins.right - 40, 760);
    const scale = Math.min(1, maxTitleW / 760);
    this.title.setScale(scale);
    this.title.setPosition(Math.round(w / 2), Math.round(h * 0.26));
    this.titleGlow?.setPosition(Math.round(w / 2), Math.round(h * 0.26))
      .setScale(7 * scale, 3 * scale);

    const first = Math.round(h * 0.55);
    const step = 86;
    this.buttons.forEach((b, i) => b.setPosition(Math.round(w / 2), first + i * step));

    const hintY = Math.round(h - ins.bottom - 40);
    const tw = Math.max(
      (this.hintA as unknown as { displayWidth: number }).displayWidth,
      (this.hintB as unknown as { displayWidth: number }).displayWidth,
    );
    const hw = Math.min(w - ins.left - ins.right, Math.round(tw) + 72);
    this.hintPanel.resize(hw, 76);
    this.hintPanel.setPosition(Math.round(w / 2), hintY);
    this.hintA.setPosition(Math.round(w / 2), hintY - 16);
    this.hintB.setPosition(Math.round(w / 2), hintY + 14);
    this.version.setPosition(Math.round(w - ins.right), Math.round(ins.top));
  }

  override update(time: number, delta: number): void {
    this.backdrop.update(time, Math.min(delta, 50) / 1000);
  }

  private goSettings(): void {
    this.scene.start('SettingsScene', { from: 'MenuScene' });
  }

  private start(): void {
    if (this.starting) return;
    this.starting = true;
    this.cameras.main.fadeOut(520, 0, 0, 0);
    this.time.delayedCall(540, () => this.scene.start('GameScene', {}));
  }
}

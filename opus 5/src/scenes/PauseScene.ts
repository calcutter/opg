import Phaser from 'phaser';
import { COLORS } from '../config';
import { SettingsStore } from '../core/Settings';
import { audio } from '../core/AudioBus';
import { makeButton, makeSlider } from '../ui/Widgets';
import type { ButtonApi } from '../ui/Widgets';
import { Panel, icon as uiIcon, insets, txt } from '../ui/Theme';
import type { Txt } from '../ui/Theme';
import type { GameScene } from './GameScene';

/**
 * Pause overlay: resume, volume sliders and abandon-run (with a confirm step so a
 * mis-tap never throws a run away). Resumes GameScene and HudScene together.
 *
 * OWNER: agent A7.
 */
export class PauseScene extends Phaser.Scene {
  private dim!: Phaser.GameObjects.Rectangle;
  private vignette: Phaser.GameObjects.Image | null = null;
  private panel!: Panel;
  private title!: Txt;
  private subtitle!: Txt;
  private rows: { glyph: Phaser.GameObjects.Image | null; name: Txt; control: Phaser.GameObjects.Container }[] = [];
  private resumeBtn!: Phaser.GameObjects.Container;
  private abandonBtn!: Phaser.GameObjects.Container;
  private confirming = false;
  private confirmTimer?: Phaser.Time.TimerEvent;

  constructor() { super({ key: 'PauseScene', active: false }); }

  create(): void {
    this.rows = [];
    this.confirming = false;
    const w = this.scale.width, h = this.scale.height;

    this.dim = this.add.rectangle(0, 0, w, h, 0x05070d, 0.6).setOrigin(0, 0).setInteractive();
    if (this.textures.exists('vignette')) {
      this.vignette = this.add.image(w / 2, h / 2, 'vignette').setAlpha(0.6);
    }

    this.panel = new Panel(this, 0, 0, 700, 440, { alpha: 0.97 });
    this.title = txt(this, 0, 0, 'PAUSED', { size: 'lg', tint: COLORS.uiAccent, letterSpacing: 5 });
    this.subtitle = txt(this, 0, 0, 'THE NIGHT WAITS', { size: 'xs', tint: COLORS.uiDim, letterSpacing: 3 });

    const s = SettingsStore.get();
    this.addRow('sfx', 'SFX', makeSlider(this, 0, 0, {
      width: 260, value: s.sfxVolume,
      onChange: (v) => SettingsStore.set('sfxVolume', v),
    }));
    this.addRow('music', 'MUSIC', makeSlider(this, 0, 0, {
      width: 260, value: s.musicVolume,
      onChange: (v) => SettingsStore.set('musicVolume', v),
    }));

    this.resumeBtn = makeButton(this, 0, 0, 'RESUME', {
      width: 300, icon: 'shovel', onClick: () => this.resume(),
    });
    this.abandonBtn = makeButton(this, 0, 0, 'ABANDON RUN', {
      width: 300, accent: COLORS.uiDanger,
      onClick: () => this.abandon(),
    });

    this.layout(w, h);
    this.scale.on('resize', this.onResize, this);
    this.input.keyboard?.on('keydown-ESC', this.resume, this);
    this.input.keyboard?.on('keydown-P', this.resume, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off('resize', this.onResize, this);
      this.input.keyboard?.off('keydown-ESC', this.resume, this);
      this.input.keyboard?.off('keydown-P', this.resume, this);
      this.confirmTimer?.remove();
    });

    this.panel.setScale(0.94);
    this.tweens.add({ targets: this.panel, scaleX: 1, scaleY: 1, duration: 160, ease: 'Back.Out' });
    (this.resumeBtn as Phaser.GameObjects.Container & { focusMe?: () => void }).focusMe?.();
  }

  private addRow(glyphName: string, name: string, control: Phaser.GameObjects.Container): void {
    const glyph = this.textures.exists('icons')
      ? uiIcon(this, 0, 0, glyphName, 22, COLORS.uiDim) : null;
    const t = txt(this, 0, 0, name, { size: 'sm', tint: COLORS.uiText, originX: 0, letterSpacing: 1 });
    this.rows.push({ glyph, name: t, control });
  }

  private onResize(size: Phaser.Structs.Size): void { this.layout(size.width, size.height); }

  private layout(w: number, h: number): void {
    const ins = insets(this);
    this.dim.setSize(w, h);
    this.vignette?.setPosition(w / 2, h / 2).setDisplaySize(w + 4, h + 4);

    const pw = Math.min(700, w - ins.left - ins.right);
    const ph = Math.min(442, h - 160);
    this.panel.resize(pw, ph).setPosition(Math.round(w / 2), Math.round(h / 2));
    this.title.setPosition(Math.round(w / 2), Math.round(h / 2 - ph / 2 + 52));
    this.subtitle.setPosition(Math.round(w / 2), Math.round(h / 2 - ph / 2 + 84));

    const left = w / 2 - pw / 2 + 50;
    const ctrlX = w / 2 + pw / 2 - 60 - 130 - 56;
    let y = h / 2 - ph / 2 + 142;
    for (const r of this.rows) {
      r.glyph?.setPosition(Math.round(left + 10), Math.round(y));
      r.name.setPosition(Math.round(left + 34), Math.round(y));
      r.control.setPosition(Math.round(ctrlX), Math.round(y));
      y += 62;
    }
    this.resumeBtn.setPosition(Math.round(w / 2), Math.round(y + 30));
    this.abandonBtn.setPosition(Math.round(w / 2), Math.round(y + 108));
  }

  private abandon(): void {
    const api = this.abandonBtn as Phaser.GameObjects.Container & ButtonApi;
    if (!this.confirming) {
      this.confirming = true;
      api.setLabel('SURE? TAP AGAIN');
      this.confirmTimer?.remove();
      this.confirmTimer = this.time.delayedCall(2600, () => {
        this.confirming = false;
        api.setLabel('ABANDON RUN');
      });
      return;
    }
    this.confirmTimer?.remove();
    audio().stopAllLoops();
    audio().stopMusic(400);
    this.scene.stop('HudScene');
    this.scene.stop('GameScene');
    this.scene.stop();
    this.scene.start('MenuScene');
  }

  private resume(): void {
    const g = this.scene.get('GameScene') as GameScene;
    audio().play('ui_back', { volume: 0.5 });
    this.scene.stop();
    g.resumeFromPause();
  }
}

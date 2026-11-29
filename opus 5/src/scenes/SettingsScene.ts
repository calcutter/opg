import Phaser from 'phaser';
import { COLORS } from '../config';
import { SettingsStore } from '../core/Settings';
import { Native, Platform } from '../core/Platform';
import { audio } from '../core/AudioBus';
import { Backdrop } from '../ui/Backdrop';
import { makeButton, makeSlider } from '../ui/Widgets';
import type { ButtonApi } from '../ui/Widgets';
import { Panel, icon as uiIcon, insets, txt } from '../ui/Theme';
import type { Txt } from '../ui/Theme';

interface Row {
  y: number;
  glyph: Phaser.GameObjects.Image | null;
  name: Txt;
  control: Phaser.GameObjects.Container;
}

/**
 * Settings: SFX volume, music volume, screen shake, the FPS readout and (on desktop)
 * fullscreen vs windowed. Everything persists to localStorage immediately via
 * SettingsStore and takes effect live.
 *
 * OWNER: agent A7.
 */
export class SettingsScene extends Phaser.Scene {
  private backdrop!: Backdrop;
  private panel!: Panel;
  private title!: Txt;
  private rows: Row[] = [];
  private back!: Phaser.GameObjects.Container;
  private from = 'MenuScene';

  constructor() { super('SettingsScene'); }

  create(data?: { from?: string }): void {
    this.rows = [];
    this.from = data?.from ?? 'MenuScene';
    const w = this.scale.width, h = this.scale.height;

    this.backdrop = new Backdrop(this, 'night');
    this.backdrop.create();

    this.panel = new Panel(this, 0, 0, 760, 500, { alpha: 0.94 });
    this.panel.setDepth(60);
    this.title = txt(this, 0, 0, 'SETTINGS', { size: 'lg', tint: COLORS.uiAccent, letterSpacing: 4 });
    this.title.setDepth(61);

    const s = SettingsStore.get();

    this.addRow('sfx', 'SFX VOLUME', makeSlider(this, 0, 0, {
      width: 250, value: s.sfxVolume,
      onChange: (v) => {
        SettingsStore.set('sfxVolume', v);
        audio().play('ui_hover', { volume: 0.5 });
      },
    }));

    this.addRow('music', 'MUSIC VOLUME', makeSlider(this, 0, 0, {
      width: 250, value: s.musicVolume,
      onChange: (v) => SettingsStore.set('musicVolume', v),
    }));

    if (Platform.canFullscreen) {
      const btn = makeButton(this, 0, 0, s.fullscreen ? 'FULLSCREEN' : 'WINDOWED', {
        width: 250, height: 52,
        onClick: () => {
          const next = !SettingsStore.get().fullscreen;
          SettingsStore.set('fullscreen', next);
          Native.setFullscreen(next);
          (btn as Phaser.GameObjects.Container & ButtonApi).setLabel(next ? 'FULLSCREEN' : 'WINDOWED');
        },
      });
      this.addRow('fullscreen', 'DISPLAY', btn);
    }

    const shakeBtn = makeButton(this, 0, 0, s.screenShake ? 'ON' : 'OFF', {
      width: 250, height: 52,
      onClick: () => {
        const next = !SettingsStore.get().screenShake;
        SettingsStore.set('screenShake', next);
        (shakeBtn as Phaser.GameObjects.Container & ButtonApi).setLabel(next ? 'ON' : 'OFF');
      },
    });
    this.addRow('gear', 'SCREEN SHAKE', shakeBtn);

    const fpsBtn = makeButton(this, 0, 0, s.showFps ? 'ON' : 'OFF', {
      width: 250, height: 52,
      onClick: () => {
        const next = !SettingsStore.get().showFps;
        SettingsStore.set('showFps', next);
        (fpsBtn as Phaser.GameObjects.Container & ButtonApi).setLabel(next ? 'ON' : 'OFF');
      },
    });
    this.addRow('gear', 'FPS COUNTER', fpsBtn);

    this.back = makeButton(this, 0, 0, 'BACK', {
      width: 260, onClick: () => this.goBack(),
    });
    this.back.setDepth(61);

    this.layout(w, h);
    this.scale.on('resize', this.onResize, this);
    this.input.keyboard?.on('keydown-ESC', this.goBack, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off('resize', this.onResize, this);
      this.input.keyboard?.off('keydown-ESC', this.goBack, this);
      this.backdrop.destroy();
    });
    this.cameras.main.fadeIn(280, 0, 0, 0);
  }

  private addRow(glyphName: string, name: string, control: Phaser.GameObjects.Container): void {
    const glyph = this.textures.exists('icons')
      ? uiIcon(this, 0, 0, glyphName, 24, COLORS.uiDim) : null;
    glyph?.setDepth(61);
    const t = txt(this, 0, 0, name, { size: 'sm', tint: COLORS.uiText, originX: 0, letterSpacing: 1 });
    t.setDepth(61);
    control.setDepth(61);
    this.rows.push({ y: 0, glyph, name: t, control });
  }

  private onResize(size: Phaser.Structs.Size): void { this.layout(size.width, size.height); }

  private layout(w: number, h: number): void {
    const ins = insets(this);
    this.backdrop.layout(w, h);

    const pw = Math.min(780, w - ins.left - ins.right);
    const rowStep = 72;
    const ph = Math.min(h - 220, 96 + this.rows.length * rowStep);
    this.panel.resize(pw, ph);
    this.panel.setPosition(Math.round(w / 2), Math.round(h / 2));
    this.title.setPosition(Math.round(w / 2), Math.round(h / 2 - ph / 2 + 44));

    const left = w / 2 - pw / 2 + 48;
    const ctrlX = w / 2 + pw / 2 - 52 - 125 - 56;
    let y = h / 2 - ph / 2 + 110;
    for (const r of this.rows) {
      r.glyph?.setPosition(Math.round(left + 12), Math.round(y));
      r.name.setPosition(Math.round(left + 36), Math.round(y));
      r.control.setPosition(Math.round(ctrlX), Math.round(y));
      y += rowStep;
    }
    this.back.setPosition(Math.round(w / 2), Math.round(h / 2 + ph / 2 + 56));
  }

  override update(time: number, delta: number): void {
    this.backdrop.update(time, Math.min(delta, 50) / 1000);
  }

  private goBack(): void {
    audio().play('ui_back', { volume: 0.6 });
    this.scene.start(this.from);
  }
}

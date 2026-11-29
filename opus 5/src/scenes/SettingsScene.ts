import Phaser from 'phaser';
import { COLORS } from '../config';
import { SettingsStore } from '../core/Settings';
import { Native, Platform } from '../core/Platform';
import { makeButton, makeSlider, heading, label } from '../ui/Widgets';

/**
 * Settings: SFX volume, music volume and (on desktop) fullscreen vs windowed.
 * Everything persists to localStorage immediately via SettingsStore.
 *
 * OWNER: agent A7.
 */
export class SettingsScene extends Phaser.Scene {
  constructor() { super('SettingsScene'); }

  create(): void {
    const w = this.scale.width, h = this.scale.height;
    this.add.rectangle(0, 0, w, h, 0x070a12).setOrigin(0, 0);
    this.add.rectangle(w / 2, h / 2, Math.min(760, w - 80), 480, COLORS.uiPanel, 0.9)
      .setStrokeStyle(2, COLORS.uiEdge);

    heading(this, w / 2, h / 2 - 190, 'SETTINGS', COLORS.uiAccent);

    const s = SettingsStore.get();
    let y = h / 2 - 90;

    label(this, w / 2 - 230, y, 'SFX VOLUME', COLORS.uiText, 0);
    makeSlider(this, w / 2 + 40, y, {
      value: s.sfxVolume,
      onChange: (v) => SettingsStore.set('sfxVolume', v),
    });
    y += 78;

    label(this, w / 2 - 230, y, 'MUSIC VOLUME', COLORS.uiText, 0);
    makeSlider(this, w / 2 + 40, y, {
      value: s.musicVolume,
      onChange: (v) => SettingsStore.set('musicVolume', v),
    });
    y += 78;

    if (Platform.canFullscreen) {
      label(this, w / 2 - 230, y, 'DISPLAY', COLORS.uiText, 0);
      const btn = makeButton(this, w / 2 + 70, y, s.fullscreen ? 'FULLSCREEN' : 'WINDOWED', {
        width: 240, height: 48,
        onClick: () => {
          const next = !SettingsStore.get().fullscreen;
          SettingsStore.set('fullscreen', next);
          Native.setFullscreen(next);
          const t = btn.list[1] as any;
          t.setText?.(next ? 'FULLSCREEN' : 'WINDOWED');
        },
      });
      y += 78;
    }

    label(this, w / 2 - 230, y, 'SCREEN SHAKE', COLORS.uiText, 0);
    const shakeBtn = makeButton(this, w / 2 + 70, y, s.screenShake ? 'ON' : 'OFF', {
      width: 240, height: 48,
      onClick: () => {
        const next = !SettingsStore.get().screenShake;
        SettingsStore.set('screenShake', next);
        (shakeBtn.list[1] as any).setText?.(next ? 'ON' : 'OFF');
      },
    });

    makeButton(this, w / 2, h / 2 + 196, 'BACK', {
      width: 260,
      onClick: () => this.scene.start('MenuScene'),
    });

    this.input.keyboard?.once('keydown-ESC', () => this.scene.start('MenuScene'));
  }
}

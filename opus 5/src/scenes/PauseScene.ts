import Phaser from 'phaser';
import { COLORS } from '../config';
import { SettingsStore } from '../core/Settings';
import { audio } from '../core/AudioBus';
import { makeButton, makeSlider, heading, label } from '../ui/Widgets';
import type { GameScene } from './GameScene';

/** Pause overlay with resume, volume sliders and abandon-run. OWNER: agent A7. */
export class PauseScene extends Phaser.Scene {
  constructor() { super({ key: 'PauseScene', active: false }); }

  create(): void {
    const w = this.scale.width, h = this.scale.height;
    this.add.rectangle(0, 0, w, h, 0x05070d, 0.82).setOrigin(0, 0).setInteractive();
    this.add.rectangle(w / 2, h / 2, Math.min(680, w - 80), 420, COLORS.uiPanel, 0.95)
      .setStrokeStyle(2, COLORS.uiEdge);

    heading(this, w / 2, h / 2 - 160, 'PAUSED', COLORS.uiAccent);

    const s = SettingsStore.get();
    label(this, w / 2 - 210, h / 2 - 80, 'SFX', COLORS.uiText, 0);
    makeSlider(this, w / 2 + 50, h / 2 - 80, {
      value: s.sfxVolume, onChange: (v) => SettingsStore.set('sfxVolume', v),
    });
    label(this, w / 2 - 210, h / 2 - 16, 'MUSIC', COLORS.uiText, 0);
    makeSlider(this, w / 2 + 50, h / 2 - 16, {
      value: s.musicVolume, onChange: (v) => SettingsStore.set('musicVolume', v),
    });

    makeButton(this, w / 2, h / 2 + 70, 'RESUME', { width: 300, onClick: () => this.resume() });
    makeButton(this, w / 2, h / 2 + 146, 'ABANDON RUN', {
      width: 300, accent: COLORS.uiDanger,
      onClick: () => {
        audio().stopAllLoops();
        audio().stopMusic(400);
        const g = this.scene.get('GameScene');
        this.scene.stop('HudScene');
        this.scene.stop('GameScene');
        void g;
        this.scene.stop();
        this.scene.start('MenuScene');
      },
    });

    this.input.keyboard?.on('keydown-ESC', () => this.resume());
    this.input.keyboard?.on('keydown-P', () => this.resume());
  }

  private resume(): void {
    const g = this.scene.get('GameScene') as GameScene;
    this.scene.stop();
    g.resumeFromPause();
  }
}

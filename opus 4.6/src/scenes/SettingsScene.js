import Phaser from 'phaser';
import { GAME_WIDTH, GAME_HEIGHT } from '../constants.js';

export class SettingsScene extends Phaser.Scene {
  constructor() {
    super('Settings');
  }

  create() {
    const cx = GAME_WIDTH / 2;
    const cy = GAME_HEIGHT / 2;

    this.add.rectangle(cx, cy, GAME_WIDTH, GAME_HEIGHT, 0x0a0a0a);

    this.add.text(cx, 80, 'SETTINGS', {
      fontSize: '48px', fontFamily: 'monospace', color: '#44aa44',
    }).setOrigin(0.5);

    const settings = this.registry.get('settings') || {
      sfxVolume: 0.7, musicVolume: 0.4, fullscreen: false,
    };

    this.createSlider(cx, 220, 'SFX Volume', settings.sfxVolume, (v) => {
      settings.sfxVolume = v;
      this.registry.set('settings', settings);
    });

    this.createSlider(cx, 320, 'Music Volume', settings.musicVolume, (v) => {
      settings.musicVolume = v;
      this.registry.set('settings', settings);
    });

    if (this.sys.game.device.os.desktop) {
      this.createToggle(cx, 420, 'Fullscreen', settings.fullscreen, (v) => {
        settings.fullscreen = v;
        this.registry.set('settings', settings);
        if (v) {
          this.scale.startFullscreen();
        } else {
          this.scale.stopFullscreen();
        }
      });
    }

    this.createButton(cx, GAME_HEIGHT - 100, 'BACK', () => {
      this.scene.start('Menu');
    });
  }

  createSlider(x, y, label, value, onChange) {
    this.add.text(x - 160, y - 20, label, {
      fontSize: '18px', fontFamily: 'monospace', color: '#888',
    });

    const trackW = 300;
    const trackX = x - trackW / 2;
    const track = this.add.rectangle(x, y + 15, trackW, 6, 0x333333);

    const handleX = trackX + value * trackW;
    const handle = this.add.circle(handleX, y + 15, 12, 0x44aa44);
    handle.setInteractive({ draggable: true, useHandCursor: true });

    const valText = this.add.text(x + 180, y - 20, Math.round(value * 100) + '%', {
      fontSize: '18px', fontFamily: 'monospace', color: '#44aa44',
    });

    handle.on('drag', (pointer, dragX) => {
      const clamped = Phaser.Math.Clamp(dragX, trackX, trackX + trackW);
      handle.x = clamped;
      const v = (clamped - trackX) / trackW;
      valText.setText(Math.round(v * 100) + '%');
      onChange(v);
    });
  }

  createToggle(x, y, label, value, onChange) {
    this.add.text(x - 160, y, label, {
      fontSize: '18px', fontFamily: 'monospace', color: '#888',
    });

    const bg = this.add.rectangle(x + 80, y + 10, 60, 30, value ? 0x44aa44 : 0x333333);
    bg.setStrokeStyle(2, 0x44aa44);
    const knob = this.add.circle(value ? x + 100 : x + 60, y + 10, 12, 0xffffff);
    const stateText = this.add.text(x + 130, y, value ? 'ON' : 'OFF', {
      fontSize: '18px', fontFamily: 'monospace', color: '#44aa44',
    });

    bg.setInteractive({ useHandCursor: true });
    bg.on('pointerup', () => {
      value = !value;
      bg.setFillStyle(value ? 0x44aa44 : 0x333333);
      knob.x = value ? x + 100 : x + 60;
      stateText.setText(value ? 'ON' : 'OFF');
      onChange(value);
    });
  }

  createButton(x, y, text, callback) {
    const btn = this.add.rectangle(x, y, 200, 45, 0x222222);
    btn.setStrokeStyle(2, 0x44aa44);
    btn.setInteractive({ useHandCursor: true });

    const label = this.add.text(x, y, text, {
      fontSize: '20px', fontFamily: 'monospace', color: '#44aa44',
    }).setOrigin(0.5);

    btn.on('pointerover', () => btn.setFillStyle(0x334433));
    btn.on('pointerout', () => btn.setFillStyle(0x222222));
    btn.on('pointerup', callback);
  }
}

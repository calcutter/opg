import Phaser from 'phaser';
import { COLORS, GAME_HEIGHT, GAME_WIDTH } from '../config.js';
import { loadSettings, saveSettings } from '../state.js';

const FONT = '"Trebuchet MS", "Avenir Next", sans-serif';

class Slider {
  constructor(scene, x, y, width, label, value, onChange) {
    this.scene = scene; this.x = x; this.y = y; this.width = width; this.value = value; this.onChange = onChange;
    scene.add.text(x, y - 49, label, { fontFamily: FONT, fontSize: '22px', fontStyle: 'bold', color: '#f4e5c2', letterSpacing: 3 });
    this.percent = scene.add.text(x + width, y - 49, `${Math.round(value * 100)}%`, { fontFamily: FONT, fontSize: '20px', color: '#e9b95c' }).setOrigin(1, 0);
    this.track = scene.add.rectangle(x + width / 2, y, width, 10, 0x34494a, 1).setInteractive(new Phaser.Geom.Rectangle(-width / 2, -24, width, 48), Phaser.Geom.Rectangle.Contains);
    this.fill = scene.add.rectangle(x, y, width * value, 10, COLORS.gold, 1).setOrigin(0, 0.5);
    this.knob = scene.add.circle(x + width * value, y, 17, COLORS.cream, 1).setStrokeStyle(3, COLORS.ink, 0.8).setInteractive({ draggable: true, useHandCursor: true });
    scene.input.setDraggable(this.knob);
    const apply = (pointer) => this.set((pointer.x - x) / width);
    this.track.on('pointerdown', apply);
    this.knob.on('drag', apply);
  }
  set(value) {
    this.value = Phaser.Math.Clamp(value, 0, 1);
    this.fill.width = Math.max(1, this.width * this.value);
    this.knob.x = this.x + this.width * this.value;
    this.percent.setText(`${Math.round(this.value * 100)}%`);
    this.onChange(this.value);
  }
}

export class SettingsScene extends Phaser.Scene {
  constructor() { super('Settings'); }

  create() {
    this.settings = loadSettings();
    this.cameras.main.setBackgroundColor(COLORS.ink);
    const g = this.add.graphics();
    g.fillGradientStyle(0x080b13, 0x0c1521, 0x152b2c, 0x0b121b, 1).fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    g.lineStyle(1, 0x68a4b8, 0.15);
    for (let y = 90; y < GAME_HEIGHT; y += 62) g.lineBetween(0, y, GAME_WIDTH, y - 180);
    this.add.text(105, 85, 'SETTINGS', { fontFamily: FONT, fontSize: '68px', fontStyle: 'bold', color: '#f4e5c2', letterSpacing: 7 });
    this.add.text(110, 173, 'Make the night yours.', { fontFamily: FONT, fontSize: '20px', color: '#8fa6a1', letterSpacing: 2 });

    this.musicSlider = new Slider(this, 112, 312, 600, 'MUSIC VOLUME', this.settings.music, (value) => {
      this.settings.music = value; this.persist(); this.game.audioDirector?.setMusicVolume?.(value);
    });
    this.sfxSlider = new Slider(this, 112, 442, 600, 'SFX VOLUME', this.settings.sfx, (value) => {
      this.settings.sfx = value; this.persist(); this.game.audioDirector?.setSfxVolume?.(value);
    });

    this.add.text(112, 532, 'DISPLAY MODE', { fontFamily: FONT, fontSize: '22px', fontStyle: 'bold', color: '#f4e5c2', letterSpacing: 3 });
    this.displayButtons = [
      this.toggleButton(112, 586, 286, 'WINDOWED', false),
      this.toggleButton(420, 586, 286, 'FULLSCREEN', true)
    ];
    this.refreshDisplayButtons();

    const back = this.add.rectangle(270, 746, 320, 72, 0x17252e, 1).setStrokeStyle(2, COLORS.gold, 0.9).setInteractive({ useHandCursor: true });
    const backText = this.add.text(270, 746, '←  SAVE & BACK', { fontFamily: FONT, fontSize: '24px', fontStyle: 'bold', color: '#f4e5c2', letterSpacing: 3 }).setOrigin(0.5);
    back.on('pointerover', () => { back.setFillStyle(0x2a3c43); backText.setColor('#ffffff'); });
    back.on('pointerout', () => { back.setFillStyle(0x17252e); backText.setColor('#f4e5c2'); });
    back.on('pointerup', () => this.goBack());
    this.input.keyboard?.on('keydown-ESC', () => this.goBack());
    this.input.keyboard?.on('keydown-LEFT', () => this.nudge(-0.05));
    this.input.keyboard?.on('keydown-RIGHT', () => this.nudge(0.05));
    this.input.keyboard?.on('keydown-UP', () => { this.selectedSlider = 0; });
    this.input.keyboard?.on('keydown-DOWN', () => { this.selectedSlider = 1; });
    this.input.keyboard?.on('keydown-F', () => this.setFullscreen(!this.settings.fullscreen));
    this.selectedSlider = 0;
    this.add.text(1080, 762, '← / →  ADJUST    ↑ / ↓  SELECT    F  FULLSCREEN    ESC  BACK', { fontFamily: FONT, fontSize: '14px', color: '#6f8582', letterSpacing: 1 }).setOrigin(0.5);
    this.cameras.main.fadeIn(280, 8, 11, 19);
  }

  toggleButton(x, y, width, label, value) {
    const bg = this.add.rectangle(x + width / 2, y, width, 62, 0x111a24, 1).setInteractive({ useHandCursor: true });
    const text = this.add.text(x + width / 2, y, label, { fontFamily: FONT, fontSize: '19px', fontStyle: 'bold', color: '#8fa6a1', letterSpacing: 3 }).setOrigin(0.5);
    bg.on('pointerup', () => this.setFullscreen(value));
    return { bg, text, value };
  }

  nudge(delta) {
    (this.selectedSlider === 0 ? this.musicSlider : this.sfxSlider).set((this.selectedSlider === 0 ? this.musicSlider : this.sfxSlider).value + delta);
  }

  setFullscreen(value) {
    this.settings.fullscreen = value;
    this.persist();
    if (value && !this.scale.isFullscreen) this.scale.startFullscreen();
    if (!value && this.scale.isFullscreen) this.scale.stopFullscreen();
    this.refreshDisplayButtons();
  }

  refreshDisplayButtons() {
    this.displayButtons.forEach(({ bg, text, value }) => {
      const active = value === !!this.settings.fullscreen;
      bg.setFillStyle(active ? 0x39483e : 0x111a24).setStrokeStyle(active ? 2 : 1, active ? COLORS.gold : 0x415557, active ? 1 : 0.7);
      text.setColor(active ? '#f4e5c2' : '#718785');
    });
  }

  persist() { saveSettings(this.settings); }
  goBack() { this.persist(); this.scene.start('Menu'); }
}

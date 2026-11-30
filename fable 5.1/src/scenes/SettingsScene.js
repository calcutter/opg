import Phaser from 'phaser';
import { GAME_W, GAME_H } from '../config.js';
import { audio } from '../systems/AudioManager.js';
import { settings } from '../systems/Settings.js';
import { supportsFullscreenToggle } from '../platform.js';
import { makeButton, makeLabel, makePanel, makeSlider, makeToggle, makeDim, UI } from '../ui/widgets.js';

/**
 * Modal settings overlay. Launch with `scene.launch('Settings', { from: 'Menu' })`.
 * On close it stops itself and emits 'settings:closed' on the caller scene's
 * `events` emitter (and 'settings:closed' on the game registry events).
 */
export default class SettingsScene extends Phaser.Scene {
  constructor() { super('Settings'); }

  init(data) { this.from = (data && data.from) || null; }

  create() {
    const W = GAME_W, H = GAME_H;
    this.closing = false;
    this.scene.bringToTop();

    this.dim = makeDim(this, 0.6);
    const root = this.add.container(W / 2, H / 2);
    this.root = root;
    const showFs = supportsFullscreenToggle();
    const pw = 620, ph = showFs ? 500 : 420;
    root.add(makePanel(this, 0, 0, pw, ph));
    root.add(makeLabel(this, 0, -ph / 2 + 48, 'SETTINGS', { font: 'heading', size: 36, color: UI.color.amber, origin: 0.5 }));

    let y = -ph / 2 + 150;
    const sliderW = 360;
    const sx = -40;
    this.sfx = makeSlider(this, sx, y, settings.sfxVolume, (v, final) => {
      settings.set('sfxVolume', v);
      if (final) audio.play('ui_click', { volume: 1 });
    }, { width: sliderW, label: 'Sound effects' });
    root.add(this.sfx);
    y += 96;
    this.music = makeSlider(this, sx, y, settings.musicVolume, (v) => settings.set('musicVolume', v), { width: sliderW, label: 'Music' });
    root.add(this.music);
    y += 82;

    if (showFs) {
      this.fs = makeToggle(this, 60, y, this.isFullscreen(), (on) => this.setFullscreen(on), { label: 'Fullscreen' });
      root.add(this.fs);
      y += 70;
      this.scale.on(Phaser.Scale.Events.ENTER_FULLSCREEN, this.syncFs, this);
      this.scale.on(Phaser.Scale.Events.LEAVE_FULLSCREEN, this.syncFs, this);
    }

    this.back = makeButton(this, 0, ph / 2 - 56, 'BACK', () => this.close(), { width: 220, height: 64, fontSize: 26 });
    root.add(this.back);

    root.setScale(0.9).setAlpha(0);
    this.tweens.add({ targets: root, alpha: 1, scaleX: 1, scaleY: 1, duration: 200, ease: 'Back.easeOut' });
    this.dim.setAlpha(0);
    this.tweens.add({ targets: this.dim, alpha: 0.6, duration: 200 });

    this.input.keyboard.on('keydown-ESC', () => this.close());
    this.input.keyboard.on('keydown-BACKSPACE', () => this.close());
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.ENTER_FULLSCREEN, this.syncFs, this);
      this.scale.off(Phaser.Scale.Events.LEAVE_FULLSCREEN, this.syncFs, this);
    });
  }

  isFullscreen() {
    if (window.opg && typeof window.opg.isFullscreen === 'function') {
      try { const v = window.opg.isFullscreen(); if (typeof v === 'boolean') return v; } catch (e) { /* ignore */ }
    }
    return this.scale.isFullscreen || !!document.fullscreenElement;
  }

  setFullscreen(on) {
    settings.set('fullscreen', on);
    if (window.opg && typeof window.opg.setFullscreen === 'function') {
      try { window.opg.setFullscreen(!!on); return; } catch (e) { /* fall back */ }
    }
    try {
      if (on && !this.scale.isFullscreen) this.scale.startFullscreen();
      else if (!on && this.scale.isFullscreen) this.scale.stopFullscreen();
    } catch (e) { /* unsupported */ }
  }

  syncFs() {
    if (this.fs) this.fs.setValue(this.isFullscreen());
  }

  close() {
    if (this.closing) return;
    this.closing = true;
    audio.play('ui_click');
    this.tweens.add({ targets: this.root, alpha: 0, scaleX: 0.92, scaleY: 0.92, duration: 140 });
    this.tweens.add({ targets: this.dim, alpha: 0, duration: 160, onComplete: () => {
      const from = this.from && this.scene.get(this.from);
      this.scene.stop();
      if (from && from.events) from.events.emit('settings:closed');
      this.game.registry.events.emit('settings:closed', this.from);
    } });
  }
}

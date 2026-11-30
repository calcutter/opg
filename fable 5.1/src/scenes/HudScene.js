import Phaser from 'phaser';
import { GAME_W, GAME_H } from '../config.js';
import { audio } from '../systems/AudioManager.js';
import { isTouchDevice } from '../platform.js';
import InputManager from '../input/InputManager.js';
import Hud from '../ui/Hud.js';
import { makeButton, makeLabel, makePanel, makeDim, UI } from '../ui/widgets.js';

/**
 * Runs on top of the Game scene. Launch with:
 *     this.scene.launch('Hud', { gameScene: this });
 *
 * Exposes `inputManager` (created in create()). GameScene must call
 * `inputManager.update(player.x, player.y)` once per frame itself: HudScene
 * does NOT call it (Game updates before Hud in the scene list).
 *
 * Listens on gameScene.events:
 *   hud:hp (hp, max)  hud:weapon (key, ammo|null)  hud:time (elapsedMs, progress01)
 *   hud:kills (n)  hud:flashlight (on)  hud:message (text)  hud:damage  hud:ambient ([r,g,b])
 *   game:over ({ won, kills, elapsedMs })
 * Emits on gameScene.events: 'game:pause', 'game:resume' (and pauses/resumes the Game scene).
 * 'pause' one-shots from the InputManager are handled HERE; GameScene should ignore consume('pause').
 */
export default class HudScene extends Phaser.Scene {
  constructor() { super('Hud'); }

  init(data) {
    this.gameScene = (data && data.gameScene) || this.scene.get('Game');
  }

  create() {
    const gs = this.gameScene;
    const cam = (gs && gs.cameras && gs.cameras.main) || this.cameras.main;
    this.paused = false;
    this.settingsOpen = false;
    this.over = false;

    this.inputManager = new InputManager(this, cam);
    const isTouch = this.inputManager.isTouch;
    this.hud = new Hud(this, { isTouch, sideInset: this.inputManager.sideInset });

    // --- game events -------------------------------------------------------
    const ev = gs && gs.events;
    this._handlers = {
      'hud:hp': (hp, max) => this.hud.setHp(hp, max),
      'hud:weapon': (key, ammo) => { this.hud.setWeapon(key, ammo); this.inputManager.setWeapon(key); },
      'hud:time': (elapsedMs, p) => this.hud.setTime(elapsedMs, p),
      'hud:kills': (n) => this.hud.setKills(n),
      'hud:flashlight': (on) => { this.hud.setFlashlight(on); this.inputManager.setFlashlight(true, on); },
      'hud:message': (text) => this.hud.message(text),
      'hud:damage': () => this.hud.damage(),
      'hud:ambient': (rgb) => this.hud.setAmbient(rgb),
      'game:over': (data) => this.onGameOver(data),
    };
    if (ev) for (const [name, fn] of Object.entries(this._handlers)) ev.on(name, fn);

    // --- pause -------------------------------------------------------------
    this.inputManager.on('pause', () => this.togglePause());
    this.events.on('settings:closed', () => { this.settingsOpen = false; if (this.pausePanel) this.pausePanel.setVisible(true); });

    // --- crosshair ---------------------------------------------------------
    if (!isTouch) {
      this.input.setDefaultCursor('none');
      this.crosshair = this.add.image(GAME_W / 2, GAME_H / 2, 'crosshair').setDepth(200).setAlpha(0.95);
    }

    // auto-pause when the tab loses focus
    this._onBlur = () => { if (!this.paused && !this.over) this.setPaused(true); };
    this.game.events.on(Phaser.Core.Events.BLUR, this._onBlur);

    this.cameras.main.fadeIn(400, 0, 0, 0);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.onShutdown());
  }

  update(time, delta) {
    this.hud.update(time, delta);
    const gs = this.gameScene;
    const player = gs && gs.player;
    if (player && player.hasFlashlight !== undefined) {
      this.hud.setFlashlightOwned(!!player.hasFlashlight);
      this.inputManager.setFlashlight(!!player.hasFlashlight, this.hud.flashOn);
    }
    if (this.crosshair && this.crosshair.visible) {
      const p = this.input.mousePointer || this.input.activePointer;
      this.crosshair.setPosition(p.x, p.y);
    }
  }

  // ------------------------------------------------------------------ pause
  togglePause() {
    if (this.over || this.settingsOpen) return;
    this.setPaused(!this.paused);
  }

  setPaused(on) {
    if (this.paused === on || this.over) return;
    this.paused = on;
    const gs = this.gameScene;
    if (on) {
      this.inputManager.setEnabled(false);
      if (gs && gs.scene && gs.scene.isActive()) gs.scene.pause();
      if (gs && gs.events) gs.events.emit('game:pause');
      this.showPausePanel();
      if (this.crosshair) { this.crosshair.setVisible(false); this.input.setDefaultCursor('default'); }
      audio.play('ui_click', { volume: 0.6 });
    } else {
      this.hidePausePanel();
      if (gs && gs.scene && gs.scene.isPaused()) gs.scene.resume();
      if (gs && gs.events) gs.events.emit('game:resume');
      this.inputManager.setEnabled(true);
      if (this.crosshair) { this.crosshair.setVisible(true); this.input.setDefaultCursor('none'); }
    }
  }

  showPausePanel() {
    if (this.pausePanel) { this.pausePanel.setVisible(true); return; }
    const c = this.add.container(0, 0).setDepth(100);
    const dim = makeDim(this, 0.6);
    c.add(dim);
    const cx = GAME_W / 2, cy = GAME_H / 2;
    c.add(makePanel(this, cx, cy, 460, 440));
    c.add(makeLabel(this, cx, cy - 160, 'PAUSED', { font: 'heading', size: 44, color: UI.color.amber, origin: 0.5 }));
    c.add(makeButton(this, cx, cy - 60, 'RESUME', () => this.setPaused(false), { width: 300, height: 72, fontSize: 28 }));
    c.add(makeButton(this, cx, cy + 30, 'SETTINGS', () => this.openSettings(), { width: 300, height: 72, fontSize: 26 }));
    c.add(makeButton(this, cx, cy + 120, 'QUIT TO MENU', () => this.quitToMenu(), { width: 300, height: 72, fontSize: 24 }));
    c.add(makeLabel(this, cx, cy + 190, 'Esc / P to resume', { font: 'body', size: 15, color: UI.color.muted, origin: 0.5 }));
    c.setAlpha(0);
    this.tweens.add({ targets: c, alpha: 1, duration: 160 });
    this.pausePanel = c;
  }

  hidePausePanel() {
    if (!this.pausePanel) return;
    const p = this.pausePanel;
    this.pausePanel = null;
    this.tweens.add({ targets: p, alpha: 0, duration: 120, onComplete: () => p.destroy() });
  }

  openSettings() {
    if (this.settingsOpen) return;
    this.settingsOpen = true;
    if (this.pausePanel) this.pausePanel.setVisible(false);
    this.scene.launch('Settings', { from: 'Hud' });
  }

  quitToMenu() {
    this.over = true;
    audio.playMusic('menu', { fade: 800 });
    this.cameras.main.fadeOut(300, 0, 0, 0);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      const gs = this.gameScene;
      if (gs && gs.scene) { if (gs.scene.isPaused()) gs.scene.resume(); gs.scene.stop(); }
      this.scene.start('Menu');
    });
  }

  // --------------------------------------------------------------- game over
  onGameOver(data = {}) {
    if (this.over) return;
    this.over = true;
    this.inputManager.setEnabled(false);
    if (this.crosshair) { this.crosshair.setVisible(false); this.input.setDefaultCursor('default'); }
    if (this.pausePanel) this.hidePausePanel();
    if (data.won) this.hud.message('Sunrise', { color: UI.color.amber, size: 48, hold: 1200 });
    this.time.delayedCall(1200, () => {
      this.cameras.main.fadeOut(400, 0, 0, 0);
      this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
        const gs = this.gameScene;
        if (gs && gs.scene) { if (gs.scene.isPaused()) gs.scene.resume(); gs.scene.stop(); }
        this.scene.start('GameOver', { won: !!data.won, kills: data.kills || 0, elapsedMs: data.elapsedMs || 0 });
      });
    });
  }

  onShutdown() {
    const ev = this.gameScene && this.gameScene.events;
    if (ev && this._handlers) for (const [name, fn] of Object.entries(this._handlers)) ev.off(name, fn);
    this.game.events.off(Phaser.Core.Events.BLUR, this._onBlur);
    this.events.off('settings:closed');
    if (this.scene.isActive('Settings')) this.scene.stop('Settings');
    this.input.setDefaultCursor('default');
    if (this.inputManager) { this.inputManager.destroy(); this.inputManager = null; }
    if (this.hud) { this.hud.destroy(); this.hud = null; }
    this.pausePanel = null;
  }
}

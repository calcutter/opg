import Phaser from 'phaser';
import { GAME_W, GAME_H } from '../config.js';
import { audio } from '../systems/AudioManager.js';
import { makeButton, makeLabel, UI } from '../ui/widgets.js';

function fmtTime(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Receives { won, kills, elapsedMs } */
export default class GameOverScene extends Phaser.Scene {
  constructor() { super('GameOver'); }

  init(data) {
    this.won = !!(data && data.won);
    this.kills = (data && data.kills) || 0;
    this.elapsedMs = (data && data.elapsedMs) || 0;
  }

  create() {
    const W = GAME_W, H = GAME_H;
    const won = this.won;
    this.leaving = false;

    const bg = this.add.image(W / 2, H / 2, 'menu_bg').setDisplaySize(W, H);
    if (won) {
      bg.setTint(0xffd9a8);
      // sunrise: warm radial glow rising from the bottom
      const sun = this.add.image(W / 2, H + 120, 'light_radial').setDisplaySize(2200, 1400).setTint(0xffb060).setAlpha(0.75).setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({ targets: sun, y: H - 60, alpha: 0.9, duration: 4000, ease: 'Sine.easeOut' });
      this.add.rectangle(0, 0, W, H, 0xffc080, 0.18).setOrigin(0).setBlendMode(Phaser.BlendModes.ADD);
    } else {
      bg.setTint(0x5a3030);
      this.add.rectangle(0, 0, W, H, 0x200000, 0.55).setOrigin(0);
      this.add.image(W / 2, H / 2, 'vignette').setDisplaySize(W, H).setTint(0xff2020).setAlpha(0.6);
    }
    this.fog = this.add.tileSprite(0, 0, W, H, 'fog_1').setOrigin(0).setAlpha(won ? 0.12 : 0.18).setBlendMode(Phaser.BlendModes.SCREEN);
    this.add.image(W / 2, H / 2, 'vignette').setDisplaySize(W, H).setAlpha(0.6);

    const title = makeLabel(this, W / 2, 250, won ? 'YOU SURVIVED THE NIGHT' : "YOU DIDN'T MAKE IT", {
      font: 'heading', size: 64, color: won ? UI.color.amber : '#ff6b5a', origin: 0.5, align: 'center', shadowBlur: 10,
    });
    title.setStroke('#000000', 4);
    const sub = makeLabel(this, W / 2, 322, won ? 'The sun rises over the village.' : 'The village belongs to the dead.', {
      font: 'heading', size: 26, color: UI.color.parchment, origin: 0.5,
    });

    const statsY = 430;
    const stats = this.add.container(W / 2, statsY);
    const stat = (x, icon, value, label) => {
      const c = this.add.container(x, 0);
      c.add(this.add.image(0, -36, icon).setDisplaySize(40, 40));
      c.add(makeLabel(this, 0, 8, value, { font: 'mono', size: 44, color: UI.color.parchment, origin: 0.5 }));
      c.add(makeLabel(this, 0, 48, label, { font: 'body', size: 16, color: UI.color.muted, origin: 0.5 }));
      stats.add(c);
    };
    stat(-150, 'icon_skull', String(this.kills), 'KILLS');
    stat(150, won ? 'icon_sun' : 'icon_moon', won ? '5:00' : fmtTime(this.elapsedMs), won ? 'NIGHT SURVIVED' : 'SURVIVED');
    makeLabel(this, W / 2, statsY + 96, won ? `Night survived with ${this.kills} kills` : `Survived ${fmtTime(this.elapsedMs)}  ·  ${this.kills} kills`, {
      font: 'body', size: 20, color: UI.color.muted, origin: 0.5,
    });

    this.btnAgain = makeButton(this, W / 2 - 180, 660, 'PLAY AGAIN', () => this.playAgain(), { width: 320, height: 80, fontSize: 30 });
    this.btnMenu = makeButton(this, W / 2 + 180, 660, 'MENU', () => this.toMenu(), { width: 320, height: 80, fontSize: 30 });
    makeLabel(this, W / 2, 730, 'Enter: play again   ·   Esc: menu', { font: 'body', size: 15, color: UI.color.muted, origin: 0.5 }).setAlpha(0.8);

    // entrance
    this.cameras.main.fadeIn(700, 0, 0, 0);
    for (const [o, delay] of [[title, 200], [sub, 420], [stats, 650], [this.btnAgain, 900], [this.btnMenu, 1000]]) {
      const ty = o.y; o.setAlpha(0); o.y = ty + 24;
      this.tweens.add({ targets: o, alpha: 1, y: ty, duration: 500, delay, ease: 'Quad.easeOut' });
    }

    audio.stopMusic({ fade: 300 });
    audio.play(won ? 'victory' : 'defeat', { volume: 1 });
    this.time.delayedCall(won ? 2600 : 1800, () => { if (this.scene.isActive()) audio.playMusic('menu', { fade: 2000, volume: 0.7 }); });

    this.input.keyboard.on('keydown-ENTER', () => this.playAgain());
    this.input.keyboard.on('keydown-SPACE', () => this.playAgain());
    this.input.keyboard.on('keydown-ESC', () => this.toMenu());
  }

  update(time, delta) {
    this.fog.tilePositionX += 12 * delta / 1000;
  }

  leave(fn) {
    if (this.leaving) return;
    this.leaving = true;
    this.btnAgain.setEnabled(false); this.btnMenu.setEnabled(false);
    this.cameras.main.fadeOut(350, 0, 0, 0);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, fn);
  }

  playAgain() {
    this.leave(() => { audio.playMusic('night', { fade: 600 }); this.scene.start('Game'); });
  }

  toMenu() {
    this.leave(() => { audio.playMusic('menu', { fade: 600 }); this.scene.start('Menu'); });
  }
}

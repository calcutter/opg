import Phaser from 'phaser';
import { COLORS, FOG } from '../config';
import type { RunStats } from '../core/Events';
import { makeButton, heading, label } from '../ui/Widgets';
import { audio } from '../core/AudioBus';

/**
 * Victory / defeat screen with the run summary and a retry button.
 * OWNER: agent A7 — victory should feel like sunrise, defeat like the dark closing in.
 */
export class ResultScene extends Phaser.Scene {
  constructor() { super('ResultScene'); }

  create(data: { stats?: RunStats }): void {
    const w = this.scale.width, h = this.scale.height;
    const stats: RunStats = data?.stats
      ?? (this.registry.get('runStats') as RunStats)
      ?? { kills: 0, survived: 0, score: 0, cratesBroken: 0, shotsFired: 0, won: false };

    const won = stats.won;
    this.add.rectangle(0, 0, w, h, won ? 0x1a1208 : 0x07080d).setOrigin(0, 0);

    FOG.layers.forEach((cfg, i) => {
      const ts = this.add.tileSprite(0, 0, w, h, cfg.key)
        .setOrigin(0, 0).setAlpha(cfg.alpha * (won ? 0.8 : 1.6))
        .setTint(won ? 0xffc9a0 : cfg.tint)
        .setTileScale(cfg.scale, cfg.scale)
        .setBlendMode(Phaser.BlendModes.SCREEN);
      this.tweens.add({ targets: ts, tilePositionX: 800, duration: 60000 - i * 12000, repeat: -1 });
    });

    if (won) this.add.image(w / 2, h + 40, 'sun').setScale(2.6).setAlpha(0.7).setBlendMode(Phaser.BlendModes.ADD);

    heading(this, w / 2, h * 0.24, won ? 'YOU SURVIVED' : 'YOU DIED',
      won ? COLORS.uiAccent : COLORS.uiDanger);
    label(this, w / 2, h * 0.24 + 48,
      won ? 'THE SUN IS UP. THE DEAD ARE STILL.' : 'THE NIGHT TOOK YOU.', COLORS.uiDim);

    const mm = Math.floor(stats.survived / 60);
    const ss = Math.floor(stats.survived % 60).toString().padStart(2, '0');
    const rows: [string, string][] = [
      ['SURVIVED', `${mm}:${ss}`],
      ['KILLS', `${stats.kills}`],
      ['SCORE', `${stats.score}`],
      ['CRATES SMASHED', `${stats.cratesBroken}`],
      ['SHOTS FIRED', `${stats.shotsFired}`],
    ];
    let y = h * 0.42;
    for (const [k, v] of rows) {
      label(this, w / 2 - 180, y, k, COLORS.uiDim, 0);
      label(this, w / 2 + 180, y, v, COLORS.uiText, 1);
      y += 40;
    }

    makeButton(this, w / 2, h * 0.84, 'PLAY AGAIN', {
      width: 300,
      onClick: () => { audio().stopMusic(300); this.scene.start('GameScene', {}); },
    });
    makeButton(this, w / 2, h * 0.84 + 76, 'MAIN MENU', {
      width: 300,
      onClick: () => this.scene.start('MenuScene'),
    });

    this.input.keyboard?.once('keydown-ENTER', () => this.scene.start('GameScene', {}));
  }
}

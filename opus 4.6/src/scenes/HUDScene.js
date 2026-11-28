import Phaser from 'phaser';
import { GAME_WIDTH, GAME_HEIGHT, GAME_DURATION, DEPTH } from '../constants.js';

export class HUDScene extends Phaser.Scene {
  constructor() {
    super('HUD');
  }

  create() {
    this.healthBar = this.add.graphics();
    this.healthText = this.add.text(20, 20, 'HP: 100', {
      fontSize: '16px', fontFamily: 'monospace', color: '#ff4444',
    });

    this.timerText = this.add.text(GAME_WIDTH / 2, 20, '5:00', {
      fontSize: '24px', fontFamily: 'monospace', color: '#ffdd44',
    }).setOrigin(0.5, 0);

    this.timerLabel = this.add.text(GAME_WIDTH / 2, 48, 'SURVIVE UNTIL DAWN', {
      fontSize: '12px', fontFamily: 'monospace', color: '#888',
    }).setOrigin(0.5, 0);

    this.weaponText = this.add.text(GAME_WIDTH - 20, 20, 'Shovel', {
      fontSize: '16px', fontFamily: 'monospace', color: '#44aa44',
    }).setOrigin(1, 0);

    this.ammoText = this.add.text(GAME_WIDTH - 20, 44, '', {
      fontSize: '14px', fontFamily: 'monospace', color: '#aaaaaa',
    }).setOrigin(1, 0);

    this.killText = this.add.text(20, GAME_HEIGHT - 30, 'Kills: 0', {
      fontSize: '14px', fontFamily: 'monospace', color: '#888',
    });

    this.waveText = this.add.text(GAME_WIDTH / 2, GAME_HEIGHT - 30, '', {
      fontSize: '20px', fontFamily: 'monospace', color: '#ffdd44',
    }).setOrigin(0.5, 1).setAlpha(0);

    this.crosshair = this.add.graphics();
    this.crosshair.lineStyle(1, 0xffffff, 0.6);
    this.crosshair.strokeCircle(0, 0, 8);
    this.crosshair.lineBetween(-12, 0, -4, 0);
    this.crosshair.lineBetween(4, 0, 12, 0);
    this.crosshair.lineBetween(0, -12, 0, -4);
    this.crosshair.lineBetween(0, 4, 0, 12);

    if (!this.sys.game.device.os.desktop) {
      this.crosshair.setVisible(false);
    }
  }

  updateHUD(data) {
    const { health, maxHealth, weapon, ammo, maxAmmo, timeLeft, kills } = data;

    this.healthBar.clear();
    this.healthBar.fillStyle(0x222222, 0.8);
    this.healthBar.fillRect(18, 42, 154, 14);
    const healthPct = health / maxHealth;
    const barColor = healthPct > 0.5 ? 0x44aa44 : healthPct > 0.25 ? 0xaaaa22 : 0xaa2222;
    this.healthBar.fillStyle(barColor, 1);
    this.healthBar.fillRect(20, 44, 150 * healthPct, 10);
    this.healthText.setText(`HP: ${health}`);

    const mins = Math.floor(timeLeft / 60);
    const secs = Math.floor(timeLeft % 60);
    this.timerText.setText(`${mins}:${secs.toString().padStart(2, '0')}`);

    if (timeLeft < 60) {
      this.timerText.setColor('#ff4444');
    } else if (timeLeft < 120) {
      this.timerText.setColor('#ffaa44');
    }

    this.weaponText.setText(weapon);
    if (ammo === Infinity) {
      this.ammoText.setText('∞');
    } else {
      this.ammoText.setText(`Ammo: ${ammo}/${maxAmmo}`);
    }

    this.killText.setText(`Kills: ${kills}`);
  }

  updateCrosshair(x, y) {
    this.crosshair.setPosition(x, y);
  }

  showWaveText(text) {
    this.waveText.setText(text);
    this.waveText.setAlpha(1);
    this.tweens.add({
      targets: this.waveText,
      alpha: 0,
      duration: 2000,
      delay: 1000,
    });
  }
}

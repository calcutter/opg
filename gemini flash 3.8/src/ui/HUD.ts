import { CONFIG } from '../config';
import { Player } from '../entities/Player';
import { AudioManager } from '../audio/AudioManager';

export class HUD {
  private scene: Phaser.Scene;
  private container: Phaser.GameObjects.Container;

  // HP Bar
  private hpBarBg!: Phaser.GameObjects.Rectangle;
  private hpBarFill!: Phaser.GameObjects.Rectangle;
  private hpText!: Phaser.GameObjects.Text;

  // Dawn Timer
  private timerText!: Phaser.GameObjects.Text;
  private dawnProgressFill!: Phaser.GameObjects.Rectangle;
  private statusText!: Phaser.GameObjects.Text;
  private sunIcon!: Phaser.GameObjects.Image;
  private moonIcon!: Phaser.GameObjects.Image;

  // Weapons & Ammo
  private weaponIcon!: Phaser.GameObjects.Image;
  private weaponNameText!: Phaser.GameObjects.Text;
  private ammoText!: Phaser.GameObjects.Text;
  private flashlightIcon!: Phaser.GameObjects.Image;

  // Kills & Stats
  private killText!: Phaser.GameObjects.Text;

  // Minimap
  private minimapGraphics!: Phaser.GameObjects.Graphics;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.container = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(45);
    this.createHUD();
  }

  private createHUD() {
    const { width, height } = this.scene.scale;

    // 1. Top-Left: Health Bar
    const hpCard = this.scene.add.rectangle(170, 48, 280, 56, 0x111622, 0.85)
      .setStrokeStyle(2, 0x334460);
    this.container.add(hpCard);

    const heartIcon = this.scene.add.image(50, 48, 'icon_heart').setScale(1.1);
    this.container.add(heartIcon);

    this.hpBarBg = this.scene.add.rectangle(185, 48, 190, 20, 0x221111, 0.9);
    this.hpBarFill = this.scene.add.rectangle(90, 48, 190, 20, 0x22cc55, 1.0).setOrigin(0, 0.5);
    this.hpText = this.scene.add.text(185, 48, '100 / 100', {
      fontFamily: 'sans-serif',
      fontSize: '13px',
      fontStyle: 'bold',
      color: '#ffffff',
    }).setOrigin(0.5);

    this.container.add([this.hpBarBg, this.hpBarFill, this.hpText]);

    // 2. Top-Center: Dawn Survival Countdown & Progress Bar
    const timerCard = this.scene.add.rectangle(width / 2, 52, 340, 68, 0x111622, 0.85)
      .setStrokeStyle(2, 0x334460);
    this.container.add(timerCard);

    this.timerText = this.scene.add.text(width / 2, 36, '05:00', {
      fontFamily: 'sans-serif',
      fontSize: '28px',
      fontStyle: 'bold',
      color: '#ffdd66',
      stroke: '#000000',
      strokeThickness: 3,
    }).setOrigin(0.5);

    this.statusText = this.scene.add.text(width / 2, 58, 'SURVIVE TO SUNRISE', {
      fontFamily: 'sans-serif',
      fontSize: '11px',
      fontStyle: 'bold',
      color: '#88aacc',
      letterSpacing: 2,
    }).setOrigin(0.5);

    // Dawn Progress Bar
    this.moonIcon = this.scene.add.image(width / 2 - 135, 74, 'icon_moon').setScale(0.65);
    this.sunIcon = this.scene.add.image(width / 2 + 135, 74, 'icon_sun').setScale(0.65);

    const dawnBarBg = this.scene.add.rectangle(width / 2, 74, 230, 8, 0x1a2030, 0.9);
    this.dawnProgressFill = this.scene.add.rectangle(width / 2 - 115, 74, 0, 8, 0xffaa22, 1.0).setOrigin(0, 0.5);

    this.container.add([this.timerText, this.statusText, this.moonIcon, this.sunIcon, dawnBarBg, this.dawnProgressFill]);

    // 3. Top-Right: Kills & Pause Button
    const statsCard = this.scene.add.rectangle(width - 170, 48, 160, 52, 0x111622, 0.85)
      .setStrokeStyle(2, 0x334460);
    this.container.add(statsCard);

    const skullIcon = this.scene.add.image(width - 225, 48, 'icon_skull').setScale(0.9);
    this.killText = this.scene.add.text(width - 180, 48, '0', {
      fontFamily: 'sans-serif',
      fontSize: '20px',
      fontStyle: 'bold',
      color: '#eeeeee',
    }).setOrigin(0, 0.5);

    // Pause Button
    const pauseBtn = this.scene.add.rectangle(width - 50, 48, 44, 44, 0x223045, 0.9)
      .setStrokeStyle(2, 0x446080)
      .setInteractive({ useHandCursor: true });
    const pauseIcon = this.scene.add.text(width - 50, 48, '❚❚', {
      fontFamily: 'sans-serif',
      fontSize: '16px',
      color: '#ffffff',
    }).setOrigin(0.5);

    pauseBtn.on('pointerdown', () => {
      AudioManager.getInstance().playSfx('ui_click', 0.8);
      this.scene.scene.pause('GameScene');
      this.scene.scene.launch('PauseScene');
    });

    this.container.add([skullIcon, this.killText, pauseBtn, pauseIcon]);

    // 4. Bottom-Left: Weapon Status & Inventory
    const weaponCard = this.scene.add.rectangle(170, height - 55, 280, 72, 0x111622, 0.85)
      .setStrokeStyle(2, 0x334460);
    this.container.add(weaponCard);

    this.weaponIcon = this.scene.add.image(65, height - 55, 'shovel').setScale(0.9);
    this.weaponNameText = this.scene.add.text(125, height - 70, 'SHOVEL', {
      fontFamily: 'sans-serif',
      fontSize: '16px',
      fontStyle: 'bold',
      color: '#ffffff',
    });
    this.ammoText = this.scene.add.text(125, height - 48, 'AMMO: ∞', {
      fontFamily: 'sans-serif',
      fontSize: '14px',
      fontStyle: 'bold',
      color: '#88dd88',
    });

    // Flashlight badge
    this.flashlightIcon = this.scene.add.image(280, height - 55, 'pickup_flashlight')
      .setScale(0.8)
      .setAlpha(0.2); // Faint when not acquired

    this.container.add([this.weaponIcon, this.weaponNameText, this.ammoText, this.flashlightIcon]);

    // 5. Bottom-Right: Minimap Radar
    const mmSize = 130;
    const mmX = width - mmSize - 20;
    const mmY = height - mmSize - 20;
    const mmBorder = this.scene.add.rectangle(mmX + mmSize / 2, mmY + mmSize / 2, mmSize, mmSize, 0x050a12, 0.75)
      .setStrokeStyle(2, 0x335577);
    this.minimapGraphics = this.scene.add.graphics();
    this.container.add([mmBorder, this.minimapGraphics]);
  }

  public update(player: Player, remainingSeconds: number, kills: number, hasFlashlight: boolean) {
    const { width, height } = this.scene.scale;

    // 1. Health Bar
    const hpRatio = Phaser.Math.Clamp(player.hp / player.maxHp, 0, 1);
    this.hpBarFill.width = 190 * hpRatio;
    this.hpText.setText(`${Math.max(0, Math.round(player.hp))} / ${player.maxHp}`);

    if (hpRatio > 0.5) {
      this.hpBarFill.setFillStyle(0x22cc55);
    } else if (hpRatio > 0.25) {
      this.hpBarFill.setFillStyle(0xddaa22);
    } else {
      this.hpBarFill.setFillStyle(0xee3333);
    }

    // 2. Timer & Dawn Progress
    const mins = Math.floor(remainingSeconds / 60);
    const secs = Math.floor(remainingSeconds % 60);
    this.timerText.setText(`${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`);

    const progress = 1.0 - (remainingSeconds / CONFIG.SURVIVAL_TIME_SECONDS);
    this.dawnProgressFill.width = 230 * Phaser.Math.Clamp(progress, 0, 1);

    if (progress < 0.3) {
      this.statusText.setText('MIDNIGHT SURVIVAL');
      this.timerText.setColor('#ffdd66');
    } else if (progress < 0.6) {
      this.statusText.setText('DEEP NIGHT HORDE');
      this.timerText.setColor('#ffbb44');
    } else if (progress < 0.85) {
      this.statusText.setText('TWILIGHT APPROACHES');
      this.timerText.setColor('#ff8866');
    } else {
      this.statusText.setText('DAWN IS BREAKING!');
      this.timerText.setColor('#ffee88');
    }

    // 3. Stats & Kills
    this.killText.setText(`${kills}`);

    // 4. Weapons & Flashlight
    const curWep = player.weapons.currentWeapon;
    if (curWep === 'shovel') {
      this.weaponIcon.setTexture('shovel');
      this.weaponNameText.setText('SHOVEL');
      this.ammoText.setText('AMMO: ∞').setColor('#88dd88');
    } else if (curWep === 'handgun') {
      this.weaponIcon.setTexture('handgun');
      this.weaponNameText.setText('HANDGUN');
      this.ammoText.setText(`AMMO: ${player.weapons.handgunAmmo} / ${CONFIG.WEAPONS.HANDGUN.MAX_AMMO}`)
        .setColor(player.weapons.handgunAmmo > 0 ? '#ffdd66' : '#ff4444');
    } else if (curWep === 'shotgun') {
      this.weaponIcon.setTexture('shotgun');
      this.weaponNameText.setText('SHOTGUN');
      this.ammoText.setText(`AMMO: ${player.weapons.shotgunAmmo} / ${CONFIG.WEAPONS.SHOTGUN.MAX_AMMO}`)
        .setColor(player.weapons.shotgunAmmo > 0 ? '#ff8844' : '#ff4444');
    }

    this.flashlightIcon.setAlpha(hasFlashlight ? 1.0 : 0.2);

    // 5. Minimap draw
    this.drawMinimap(player);
  }

  private drawMinimap(player: Player) {
    const { width, height } = this.scene.scale;
    const mmSize = 130;
    const mmX = width - mmSize - 20;
    const mmY = height - mmSize - 20;

    const scaleX = mmSize / CONFIG.MAP_WIDTH;
    const scaleY = mmSize / CONFIG.MAP_HEIGHT;

    this.minimapGraphics.clear();

    // Stream line
    this.minimapGraphics.lineStyle(2, 0x225588, 0.7);
    this.minimapGraphics.beginPath();
    this.minimapGraphics.moveTo(mmX + (CONFIG.MAP_WIDTH * 0.45 * scaleX), mmY);
    this.minimapGraphics.lineTo(mmX + (CONFIG.MAP_WIDTH * 0.40 * scaleX), mmY + mmSize);
    this.minimapGraphics.strokePath();

    // Village center square
    const sqX = mmX + (46 * 64 * scaleX);
    const sqY = mmY + (25 * 64 * scaleY);
    this.minimapGraphics.fillStyle(0x667788, 0.5);
    this.minimapGraphics.fillRect(sqX - 8, sqY - 6, 16, 12);

    // Player blip
    const pX = mmX + (player.sprite.x * scaleX);
    const pY = mmY + (player.sprite.y * scaleY);
    this.minimapGraphics.fillStyle(0x00ff88, 1.0);
    this.minimapGraphics.fillCircle(pX, pY, 3);
  }
}

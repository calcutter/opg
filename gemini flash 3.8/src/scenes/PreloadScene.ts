export class PreloadScene extends Phaser.Scene {
  constructor() {
    super('PreloadScene');
  }

  preload() {
    const { width, height } = this.scale;

    // Loading Bar
    const barWidth = 400;
    const barHeight = 20;
    const barX = (width - barWidth) / 2;
    const barY = height / 2;

    const bgRect = this.add.rectangle(width / 2, barY, barWidth + 8, barHeight + 8, 0x111622)
      .setStrokeStyle(2, 0x334460);
    const progressFill = this.add.rectangle(barX, barY, 0, barHeight, 0xff9922).setOrigin(0, 0.5);

    const loadingText = this.add.text(width / 2, barY - 40, 'ENTERING THE MOUNTAIN VILLAGE...', {
      fontFamily: 'sans-serif',
      fontSize: '16px',
      fontStyle: 'bold',
      color: '#cccccc',
      letterSpacing: 2,
    }).setOrigin(0.5);

    this.load.on('progress', (value: number) => {
      progressFill.width = barWidth * value;
    });

    // Load Art Assets
    const artFiles = [
      'tiles.png', 'player.png', 'zombie.png', 'skeleton.png', 'brute.png', 'dirt_emerge.png',
      'shovel.png', 'slash.png', 'handgun.png', 'shotgun.png', 'bullet.png', 'pellet.png', 'muzzle_flash.png',
      'crate.png', 'barrel.png', 'torch.png', 'pickup_flashlight.png', 'pickup_handgun.png', 'pickup_shotgun.png',
      'pickup_ammo.png', 'pickup_health.png', 'tree_pine_1.png', 'tree_pine_2.png', 'tree_dead.png', 'shrub.png',
      'boulder_large.png', 'boulder_small.png', 'cabin.png', 'barn.png', 'chapel.png', 'shed.png',
      'fence_h.png', 'fence_v.png', 'well.png', 'haystack.png', 'light_torch.png', 'light_player.png',
      'light_flashlight.png', 'fog.png', 'vignette.png', 'p_blood.png', 'p_bone.png', 'p_wood.png',
      'p_spark.png', 'p_smoke.png', 'p_dirt.png', 'p_ember.png', 'logo.png', 'joy_base.png', 'joy_thumb.png',
      'crosshair.png', 'ui_button.png', 'icon_heart.png', 'icon_skull.png', 'icon_sun.png', 'icon_moon.png'
    ];

    for (const f of artFiles) {
      const key = f.replace('.png', '');
      this.load.image(key, `assets/art/${f}`);
    }

    // Load Audio Assets
    const sfxFiles = [
      'shovel_swing.wav', 'shovel_hit.wav', 'handgun_shot.wav', 'shotgun_shot.wav', 'dry_fire.wav',
      'crate_break.wav', 'pickup.wav', 'zombie_groan.wav', 'zombie_hurt.wav', 'zombie_die.wav',
      'skeleton_rattle.wav', 'skeleton_die.wav', 'emerge.wav', 'player_hurt.wav', 'player_die.wav',
      'dawn_chime.wav', 'ui_click.wav', 'ui_hover.wav'
    ];

    for (const f of sfxFiles) {
      const key = f.replace('.wav', '');
      this.load.audio(key, `assets/audio/${f}`);
    }

    // Music
    this.load.audio('music_survivor', ['assets/audio/music_survivor.mp3', 'assets/audio/music_survivor.wav']);
  }

  create() {
    this.scene.start('MenuScene');
  }
}

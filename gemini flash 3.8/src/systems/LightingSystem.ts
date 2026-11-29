import { CONFIG } from '../config';

export interface Torch {
  x: number;
  y: number;
  baseRadius: number;
  flickerOffset: number;
}

export class LightingSystem {
  private scene: Phaser.Scene;
  private lightmap!: Phaser.GameObjects.RenderTexture;
  private fog1!: Phaser.GameObjects.TileSprite;
  private fog2!: Phaser.GameObjects.TileSprite;
  private vignette!: Phaser.GameObjects.Image;
  private torches: Torch[] = [];
  
  public hasFlashlight: boolean = false;
  private torchLightTexture!: Phaser.GameObjects.Image;
  private playerLightTexture!: Phaser.GameObjects.Image;
  private flashlightTexture!: Phaser.GameObjects.Image;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.createLighting();
  }

  private createLighting() {
    const { width, height } = this.scene.scale;

    // Create render texture matching viewport for lightmap
    this.lightmap = this.scene.add.renderTexture(0, 0, width, height)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(30)
      .setBlendMode(Phaser.BlendModes.MULTIPLY);

    // Off-screen template images for stamp rendering
    this.torchLightTexture = this.scene.make.image({ key: 'light_torch' }, false);
    this.playerLightTexture = this.scene.make.image({ key: 'light_player' }, false);
    this.flashlightTexture = this.scene.make.image({ key: 'light_flashlight' }, false);

    // Foreground parallaxing fog layers
    this.fog1 = this.scene.add.tileSprite(0, 0, width, height, 'fog')
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(26)
      .setAlpha(0.22)
      .setTint(0x8899bb);

    this.fog2 = this.scene.add.tileSprite(0, 0, width, height, 'fog')
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(28)
      .setAlpha(0.18)
      .setTint(0xaabbcc);

    // Vignette overlay
    this.vignette = this.scene.add.image(width / 2, height / 2, 'vignette')
      .setScrollFactor(0)
      .setDepth(32)
      .setAlpha(0.7)
      .setDisplaySize(width, height);
  }

  public registerTorch(x: number, y: number) {
    this.torches.push({
      x,
      y,
      baseRadius: 1.0,
      flickerOffset: Math.random() * 100,
    });
  }

  public update(time: number, delta: number, playerX: number, playerY: number, aimAngle: number, gameProgress: number) {
    const camera = this.scene.cameras.main;
    const { width, height } = this.scene.scale;

    // Update parallaxing fog
    const windSpeed1 = 0.015 * delta;
    const windSpeed2 = -0.022 * delta;
    this.fog1.tilePositionX = (camera.scrollX * 0.25) + (time * 0.02);
    this.fog1.tilePositionY = (camera.scrollY * 0.25) + (time * 0.008);
    this.fog2.tilePositionX = (camera.scrollX * 0.45) - (time * 0.03);
    this.fog2.tilePositionY = (camera.scrollY * 0.45) + (time * 0.012);

    // Adjust fog visibility as dawn approaches
    const fogAlpha = Phaser.Math.Linear(0.25, 0.08, gameProgress);
    this.fog1.setAlpha(fogAlpha);
    this.fog2.setAlpha(fogAlpha * 0.8);

    // Calculate ambient color based on 5-minute survival progress (0.0 to 1.0)
    // 0.0 = midnight (dark blue-black)
    // 0.5 = late night (deep indigo)
    // 0.75 = pre-dawn (soft purple/amber)
    // 1.0 = golden sunrise
    let ambientR = 12;
    let ambientG = 16;
    let ambientB = 28;

    if (gameProgress < 0.5) {
      const p = gameProgress / 0.5;
      ambientR = Math.round(Phaser.Math.Linear(10, 20, p));
      ambientG = Math.round(Phaser.Math.Linear(14, 24, p));
      ambientB = Math.round(Phaser.Math.Linear(26, 48, p));
    } else if (gameProgress < 0.85) {
      const p = (gameProgress - 0.5) / 0.35;
      ambientR = Math.round(Phaser.Math.Linear(20, 90, p));
      ambientG = Math.round(Phaser.Math.Linear(24, 60, p));
      ambientB = Math.round(Phaser.Math.Linear(48, 80, p));
    } else {
      const p = (gameProgress - 0.85) / 0.15;
      ambientR = Math.round(Phaser.Math.Linear(90, 240, p));
      ambientG = Math.round(Phaser.Math.Linear(60, 220, p));
      ambientB = Math.round(Phaser.Math.Linear(80, 200, p));
    }

    // Clear lightmap to ambient color
    const ambientHex = (ambientR << 16) | (ambientG << 8) | ambientB;
    this.lightmap.clear();
    this.lightmap.fill(ambientHex);

    // Draw torch lights
    for (const torch of this.torches) {
      const screenX = torch.x - camera.scrollX;
      const screenY = torch.y - camera.scrollY;

      // Cull offscreen torches
      if (screenX >= -150 && screenX <= width + 150 && screenY >= -150 && screenY <= height + 150) {
        // Natural fire flicker: layered sines
        const flicker = 0.92 + 0.16 * Math.sin((time * 0.008) + torch.flickerOffset) + 0.08 * Math.cos((time * 0.017) + torch.flickerOffset);
        this.torchLightTexture.setScale(flicker);
        this.torchLightTexture.setAlpha(0.95);
        this.lightmap.draw(this.torchLightTexture, screenX, screenY);
      }
    }

    // Draw player light
    const playerScreenX = playerX - camera.scrollX;
    const playerScreenY = playerY - camera.scrollY;
    
    // Subtle breathing pulse for player lantern
    const playerFlicker = 1.0 + 0.04 * Math.sin(time * 0.005);
    this.playerLightTexture.setScale(playerFlicker);
    this.playerLightTexture.setAlpha(1.0);
    this.lightmap.draw(this.playerLightTexture, playerScreenX, playerScreenY);

    // Draw flashlight beam if acquired
    if (this.hasFlashlight) {
      this.flashlightTexture.setRotation(aimAngle);
      this.flashlightTexture.setOrigin(0.12, 0.5); // Origin at flashlight handle
      this.flashlightTexture.setScale(1.1);
      this.flashlightTexture.setAlpha(1.0);
      this.lightmap.draw(this.flashlightTexture, playerScreenX, playerScreenY);
    }

    // Vignette opacity fades gently as daylight arrives
    this.vignette.setAlpha(Phaser.Math.Linear(0.75, 0.2, gameProgress));
  }
}

export class VirtualJoystick {
  private scene: Phaser.Scene;
  public enabled: boolean = false;

  // Left stick (movement)
  private leftBase!: Phaser.GameObjects.Image;
  private leftThumb!: Phaser.GameObjects.Image;
  private leftPointer?: Phaser.Input.Pointer;
  public moveVector: { x: number; y: number } = { x: 0, y: 0 };

  // Right stick (aiming & firing)
  private rightBase!: Phaser.GameObjects.Image;
  private rightThumb!: Phaser.GameObjects.Image;
  private rightPointer?: Phaser.Input.Pointer;
  public aimVector: { x: number; y: number } = { x: 0, y: 0 };
  public isAiming: boolean = false;

  // Touch weapon switch button
  private weaponBtn!: Phaser.GameObjects.Container;
  public onWeaponSwitch?: () => void;

  private radius = 65;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    // Auto-enable if touch device is detected
    this.enabled = this.scene.sys.game.device.input.touch;
    this.createControls();
  }

  private createControls() {
    const { width, height } = this.scene.scale;

    // Left Joystick
    const lx = 150;
    const ly = height - 150;
    this.leftBase = this.scene.add.image(lx, ly, 'joy_base')
      .setScrollFactor(0)
      .setDepth(50)
      .setScale(0.85)
      .setAlpha(0.65);

    this.leftThumb = this.scene.add.image(lx, ly, 'joy_thumb')
      .setScrollFactor(0)
      .setDepth(51)
      .setScale(0.85)
      .setAlpha(0.8);

    // Right Joystick
    const rx = width - 150;
    const ry = height - 150;
    this.rightBase = this.scene.add.image(rx, ry, 'joy_base')
      .setScrollFactor(0)
      .setDepth(50)
      .setScale(0.85)
      .setAlpha(0.65);

    this.rightThumb = this.scene.add.image(rx, ry, 'joy_thumb')
      .setScrollFactor(0)
      .setDepth(51)
      .setScale(0.85)
      .setAlpha(0.8);

    // Weapon Switch Touch Button (above right joystick)
    const btnBg = this.scene.add.image(0, 0, 'joy_thumb').setScale(0.7).setTint(0x4488cc);
    const btnText = this.scene.add.text(0, 0, 'SWAP', {
      fontFamily: 'sans-serif',
      fontSize: '14px',
      fontStyle: 'bold',
      color: '#ffffff',
    }).setOrigin(0.5);

    this.weaponBtn = this.scene.add.container(width - 90, height - 260, [btnBg, btnText])
      .setScrollFactor(0)
      .setDepth(52)
      .setSize(70, 70)
      .setInteractive({ useHandCursor: true });

    this.weaponBtn.on('pointerdown', () => {
      if (this.onWeaponSwitch) this.onWeaponSwitch();
    });

    this.setupTouchInput();
    this.setVisible(this.enabled);
  }

  public setVisible(visible: boolean) {
    this.enabled = visible;
    this.leftBase.setVisible(visible);
    this.leftThumb.setVisible(visible);
    this.rightBase.setVisible(visible);
    this.rightThumb.setVisible(visible);
    this.weaponBtn.setVisible(visible);
  }

  private setupTouchInput() {
    this.scene.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (!this.enabled) return;
      const { width, height } = this.scene.scale;

      // Left half touch: assign to left stick if not assigned
      if (pointer.x < width / 2 && !this.leftPointer) {
        this.leftPointer = pointer;
        // Snap left base to touch location
        this.leftBase.setPosition(pointer.x, pointer.y);
        this.leftThumb.setPosition(pointer.x, pointer.y);
      }
      // Right half touch: assign to right stick
      else if (pointer.x >= width / 2 && pointer.y > 100 && !this.rightPointer) {
        // Exclude weapon button area
        if (Phaser.Math.Distance.Between(pointer.x, pointer.y, this.weaponBtn.x, this.weaponBtn.y) > 45) {
          this.rightPointer = pointer;
          this.rightBase.setPosition(pointer.x, pointer.y);
          this.rightThumb.setPosition(pointer.x, pointer.y);
          this.isAiming = true;
        }
      }
    });

    this.scene.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (!this.enabled) return;

      if (this.leftPointer && pointer.id === this.leftPointer.id) {
        const dx = pointer.x - this.leftBase.x;
        const dy = pointer.y - this.leftBase.y;
        const dist = Math.hypot(dx, dy);
        const clampedDist = Math.min(dist, this.radius);
        const angle = Math.atan2(dy, dx);

        this.leftThumb.setPosition(
          this.leftBase.x + Math.cos(angle) * clampedDist,
          this.leftBase.y + Math.sin(angle) * clampedDist
        );

        this.moveVector.x = (clampedDist / this.radius) * Math.cos(angle);
        this.moveVector.y = (clampedDist / this.radius) * Math.sin(angle);
      }

      if (this.rightPointer && pointer.id === this.rightPointer.id) {
        const dx = pointer.x - this.rightBase.x;
        const dy = pointer.y - this.rightBase.y;
        const dist = Math.hypot(dx, dy);
        const clampedDist = Math.min(dist, this.radius);
        const angle = Math.atan2(dy, dx);

        this.rightThumb.setPosition(
          this.rightBase.x + Math.cos(angle) * clampedDist,
          this.rightBase.y + Math.sin(angle) * clampedDist
        );

        this.aimVector.x = Math.cos(angle);
        this.aimVector.y = Math.sin(angle);
        this.isAiming = dist > 10;
      }
    });

    const resetPointer = (pointer: Phaser.Input.Pointer) => {
      const { width, height } = this.scene.scale;
      if (this.leftPointer && pointer.id === this.leftPointer.id) {
        this.leftPointer = undefined;
        this.moveVector = { x: 0, y: 0 };
        this.leftBase.setPosition(150, height - 150);
        this.leftThumb.setPosition(150, height - 150);
      }
      if (this.rightPointer && pointer.id === this.rightPointer.id) {
        this.rightPointer = undefined;
        this.isAiming = false;
        this.rightBase.setPosition(width - 150, height - 150);
        this.rightThumb.setPosition(width - 150, height - 150);
      }
    };

    this.scene.input.on('pointerup', resetPointer);
    this.scene.input.on('pointerupoutside', resetPointer);
  }
}

import { GAME_WIDTH, GAME_HEIGHT } from '../constants.js';

export class InputManager {
  constructor(scene) {
    this.scene = scene;
    this.isMobile = false;
    this.moveX = 0;
    this.moveY = 0;
    this.aimX = 0;
    this.aimY = 0;
    this.aimAngle = 0;
    this.firing = false;
    this.keys = null;

    this.leftStick = { active: false, id: null, startX: 0, startY: 0, x: 0, y: 0 };
    this.rightStick = { active: false, id: null, startX: 0, startY: 0, x: 0, y: 0 };
    this.leftStickBase = null;
    this.leftStickThumb = null;
    this.rightStickBase = null;
    this.rightStickThumb = null;
  }

  init() {
    this.isMobile = !this.scene.sys.game.device.os.desktop;

    this.keys = this.scene.input.keyboard.addKeys({
      up: 'W', down: 'S', left: 'A', right: 'D',
      up2: 'UP', down2: 'DOWN', left2: 'LEFT', right2: 'RIGHT',
      weapon1: 'ONE', weapon2: 'TWO', weapon3: 'THREE',
      reload: 'R',
    });

    if (this.isMobile) {
      this.setupTouchControls();
    }

    this.scene.input.on('pointermove', (pointer) => {
      if (!this.isMobile) {
        this.updateMouseAim(pointer);
      }
    });

    this.scene.input.on('pointerdown', (pointer) => {
      if (!this.isMobile) {
        this.firing = true;
        this.updateMouseAim(pointer);
      } else {
        this.handleTouchDown(pointer);
      }
    });

    this.scene.input.on('pointerup', (pointer) => {
      if (!this.isMobile) {
        this.firing = false;
      } else {
        this.handleTouchUp(pointer);
      }
    });

    this.scene.input.on('pointermove', (pointer) => {
      if (this.isMobile) {
        this.handleTouchMove(pointer);
      }
    });
  }

  updateMouseAim(pointer) {
    const cam = this.scene.cameras.main;
    this.aimX = pointer.worldX;
    this.aimY = pointer.worldY;
  }

  setupTouchControls() {
    this.scene.input.addPointer(1);

    const depth = 200;
    this.leftStickBase = this.scene.add.image(150, GAME_HEIGHT - 150, 'joystick_base')
      .setScrollFactor(0).setDepth(depth).setAlpha(0);
    this.leftStickThumb = this.scene.add.image(150, GAME_HEIGHT - 150, 'joystick_thumb')
      .setScrollFactor(0).setDepth(depth + 1).setAlpha(0);
    this.rightStickBase = this.scene.add.image(GAME_WIDTH - 150, GAME_HEIGHT - 150, 'joystick_base')
      .setScrollFactor(0).setDepth(depth).setAlpha(0);
    this.rightStickThumb = this.scene.add.image(GAME_WIDTH - 150, GAME_HEIGHT - 150, 'joystick_thumb')
      .setScrollFactor(0).setDepth(depth + 1).setAlpha(0);
  }

  handleTouchDown(pointer) {
    const cam = this.scene.cameras.main;
    const screenX = pointer.x;
    const half = cam.width / 2;

    if (screenX < half && !this.leftStick.active) {
      this.leftStick.active = true;
      this.leftStick.id = pointer.id;
      this.leftStick.startX = screenX;
      this.leftStick.startY = pointer.y;
      if (this.leftStickBase) {
        this.leftStickBase.setPosition(screenX, pointer.y).setAlpha(0.5);
        this.leftStickThumb.setPosition(screenX, pointer.y).setAlpha(0.7);
      }
    } else if (screenX >= half && !this.rightStick.active) {
      this.rightStick.active = true;
      this.rightStick.id = pointer.id;
      this.rightStick.startX = screenX;
      this.rightStick.startY = pointer.y;
      this.firing = true;
      if (this.rightStickBase) {
        this.rightStickBase.setPosition(screenX, pointer.y).setAlpha(0.5);
        this.rightStickThumb.setPosition(screenX, pointer.y).setAlpha(0.7);
      }
    }
  }

  handleTouchMove(pointer) {
    const maxDist = 50;

    if (this.leftStick.active && pointer.id === this.leftStick.id) {
      const dx = pointer.x - this.leftStick.startX;
      const dy = pointer.y - this.leftStick.startY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const clamp = Math.min(dist, maxDist);
      const angle = Math.atan2(dy, dx);
      this.leftStick.x = (clamp / maxDist) * Math.cos(angle);
      this.leftStick.y = (clamp / maxDist) * Math.sin(angle);
      if (this.leftStickThumb) {
        this.leftStickThumb.setPosition(
          this.leftStick.startX + this.leftStick.x * maxDist,
          this.leftStick.startY + this.leftStick.y * maxDist
        );
      }
    }

    if (this.rightStick.active && pointer.id === this.rightStick.id) {
      const dx = pointer.x - this.rightStick.startX;
      const dy = pointer.y - this.rightStick.startY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const clamp = Math.min(dist, maxDist);
      const angle = Math.atan2(dy, dx);
      this.rightStick.x = (clamp / maxDist) * Math.cos(angle);
      this.rightStick.y = (clamp / maxDist) * Math.sin(angle);
      this.aimAngle = angle;
      if (this.rightStickThumb) {
        this.rightStickThumb.setPosition(
          this.rightStick.startX + this.rightStick.x * maxDist,
          this.rightStick.startY + this.rightStick.y * maxDist
        );
      }
    }
  }

  handleTouchUp(pointer) {
    if (this.leftStick.active && pointer.id === this.leftStick.id) {
      this.leftStick.active = false;
      this.leftStick.x = 0;
      this.leftStick.y = 0;
      if (this.leftStickBase) {
        this.leftStickBase.setAlpha(0);
        this.leftStickThumb.setAlpha(0);
      }
    }
    if (this.rightStick.active && pointer.id === this.rightStick.id) {
      this.rightStick.active = false;
      this.rightStick.x = 0;
      this.rightStick.y = 0;
      this.firing = false;
      if (this.rightStickBase) {
        this.rightStickBase.setAlpha(0);
        this.rightStickThumb.setAlpha(0);
      }
    }
  }

  update() {
    if (this.isMobile) {
      this.moveX = this.leftStick.x;
      this.moveY = this.leftStick.y;
    } else {
      this.moveX = 0;
      this.moveY = 0;
      if (this.keys.left.isDown || this.keys.left2.isDown) this.moveX = -1;
      if (this.keys.right.isDown || this.keys.right2.isDown) this.moveX = 1;
      if (this.keys.up.isDown || this.keys.up2.isDown) this.moveY = -1;
      if (this.keys.down.isDown || this.keys.down2.isDown) this.moveY = 1;
      const len = Math.sqrt(this.moveX * this.moveX + this.moveY * this.moveY);
      if (len > 1) { this.moveX /= len; this.moveY /= len; }
    }
  }

  getWeaponSwitch() {
    if (this.keys.weapon1.isDown) return 0;
    if (this.keys.weapon2.isDown) return 1;
    if (this.keys.weapon3.isDown) return 2;
    return -1;
  }

  destroy() {
    if (this.leftStickBase) this.leftStickBase.destroy();
    if (this.leftStickThumb) this.leftStickThumb.destroy();
    if (this.rightStickBase) this.rightStickBase.destroy();
    if (this.rightStickThumb) this.rightStickThumb.destroy();
  }
}

import Phaser from 'phaser';
import { AUDIO_KEYS, EVENTS, GAME_HEIGHT, GAME_WIDTH } from '../config/constants';
import { audioManager } from '../systems/AudioManager';
import { HUDState, WeaponId } from '../types/game';

interface WeaponSlotUI {
  id: WeaponId;
  bg: Phaser.GameObjects.Rectangle;
  keyBadge: Phaser.GameObjects.Text;
  nameText: Phaser.GameObjects.Text;
  ammoText: Phaser.GameObjects.Text;
}

const JOY_RADIUS = 76;
const JOY_KNOB_RADIUS = 29;
const LEFT_JOY_X = 165;
const LEFT_JOY_Y = GAME_HEIGHT - 165;
const RIGHT_JOY_X = GAME_WIDTH - 165;
const RIGHT_JOY_Y = GAME_HEIGHT - 165;

export class HUDScene extends Phaser.Scene {
  // Low HP vignette
  private lowHpGraphics!: Phaser.GameObjects.Graphics;
  private lowHpPulse = 0;

  // Top-left HP & Kills
  private hpBarFill!: Phaser.GameObjects.Rectangle;
  private hpText!: Phaser.GameObjects.Text;
  private killsText!: Phaser.GameObjects.Text;

  // Top-center Sunrise Timer
  private timerText!: Phaser.GameObjects.Text;
  private phaseText!: Phaser.GameObjects.Text;
  private horizonFill!: Phaser.GameObjects.Rectangle;
  private sunMarker!: Phaser.GameObjects.Arc;

  // Top-right Pause & Flashlight
  private flashlightBg!: Phaser.GameObjects.Rectangle;
  private flashlightDot!: Phaser.GameObjects.Arc;
  private flashlightText!: Phaser.GameObjects.Text;

  // Bottom-center Weapon Hotbar
  private weaponSlots: WeaponSlotUI[] = [];

  // Mobile Dual Virtual Joysticks
  private joystickContainer!: Phaser.GameObjects.Container;
  private leftKnob!: Phaser.GameObjects.Arc;
  private rightKnob!: Phaser.GameObjects.Arc;
  private rightRing!: Phaser.GameObjects.Arc;
  private leftPointerId: number | null = null;
  private rightPointerId: number | null = null;

  // Pause overlay
  private pauseOverlay!: Phaser.GameObjects.Container;

  private lastState: HUDState | null = null;
  private onHudUpdate!: (state: HUDState) => void;

  constructor() {
    super({ key: 'HUDScene' });
  }

  public create(): void {
    // Enable extra touch pointers for simultaneous left+right joysticks + button taps
    this.input.addPointer(2);

    this.lowHpGraphics = this.add.graphics().setDepth(1);

    this.buildTopLeftHealthAndKills();
    this.buildTopCenterSunriseClock();
    this.buildTopRightControls();
    this.buildBottomWeaponHotbar();
    this.buildVirtualJoysticks();
    this.buildPauseOverlay();

    this.onHudUpdate = (state: HUDState) => this.applyHUDState(state);
    this.game.events.on(EVENTS.HUD_UPDATE, this.onHudUpdate);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
  }

  public override update(_time: number, delta: number): void {
    const dtSec = Math.min(0.05, delta / 1000);
    const hp = this.lastState?.hp ?? 100;

    this.lowHpGraphics.clear();
    if (hp > 0 && hp <= 30 && !this.lastState?.isPaused) {
      this.lowHpPulse += dtSec * 5.2;
      const severity = Phaser.Math.Clamp((30 - hp) / 30, 0.25, 1);
      const alpha = (0.18 + 0.16 * (0.5 + 0.5 * Math.sin(this.lowHpPulse))) * severity;
      const thickness = 34;

      this.lowHpGraphics.fillStyle(0xd61c24, alpha);
      this.lowHpGraphics.fillRect(0, 0, GAME_WIDTH, thickness);
      this.lowHpGraphics.fillRect(0, GAME_HEIGHT - thickness, GAME_WIDTH, thickness);
      this.lowHpGraphics.fillRect(0, thickness, thickness, GAME_HEIGHT - thickness * 2);
      this.lowHpGraphics.fillRect(
        GAME_WIDTH - thickness,
        thickness,
        thickness,
        GAME_HEIGHT - thickness * 2
      );
    }
  }

  private buildTopLeftHealthAndKills(): void {
    const x = 26;
    const y = 24;

    // Health frame
    this.add
      .rectangle(x + 150, y + 26, 300, 52, 0x0b101a, 0.84)
      .setStrokeStyle(2, 0x3b4d68, 0.85);

    // Health bar track
    this.add.rectangle(x + 150, y + 26, 276, 26, 0x1a141c, 1).setStrokeStyle(1, 0x4c242b, 0.9);

    this.hpBarFill = this.add
      .rectangle(x + 14, y + 26, 272, 22, 0xd63638, 1)
      .setOrigin(0, 0.5);

    this.hpText = this.add
      .text(x + 150, y + 26, 'HP 100 / 100', {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#fff5e6',
        stroke: '#14080a',
        strokeThickness: 3,
      })
      .setOrigin(0.5);

    // Kill counter badge
    this.add
      .rectangle(x + 86, y + 74, 172, 32, 0x0b101a, 0.8)
      .setStrokeStyle(1, 0x3b4d68, 0.8);

    this.killsText = this.add
      .text(x + 86, y + 74, 'KILLS  0', {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#f2cfa0',
        letterSpacing: 2,
      })
      .setOrigin(0.5);
  }

  private buildTopCenterSunriseClock(): void {
    const cx = GAME_WIDTH * 0.5;
    const topY = 20;

    // Container card
    this.add
      .rectangle(cx, topY + 42, 390, 84, 0x0b101a, 0.84)
      .setStrokeStyle(2, 0x475773, 0.85);

    this.timerText = this.add
      .text(cx, topY + 23, '05:00', {
        fontFamily: '"Georgia", "Times New Roman", serif',
        fontSize: '30px',
        fontStyle: 'bold',
        color: '#ffe5ad',
        stroke: '#070a10',
        strokeThickness: 4,
      })
      .setOrigin(0.5);

    this.phaseText = this.add
      .text(cx, topY + 48, 'MIDNIGHT', {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#9db4d4',
        letterSpacing: 4,
      })
      .setOrigin(0.5);

    // Horizon Progress Bar (Moon left -> Sun right)
    const barW = 290;
    const barY = topY + 69;

    // Crescent moon icon on left
    const moonX = cx - barW * 0.5 - 20;
    this.add.circle(moonX, barY, 7, 0xb8d4f5, 0.95);
    this.add.circle(moonX + 3, barY - 1, 6, 0x0b101a, 1);

    // Rising sun icon on right
    const sunX = cx + barW * 0.5 + 20;
    this.add.circle(sunX, barY, 7, 0xffbe3b, 0.95);
    this.add.circle(sunX, barY, 10, 0xff9f1c, 0.25);

    // Track
    this.add.rectangle(cx, barY, barW, 8, 0x161f30, 1).setStrokeStyle(1, 0x3b4c6b, 0.9);

    this.horizonFill = this.add
      .rectangle(cx - barW * 0.5, barY, 0, 6, 0xf2a341, 1)
      .setOrigin(0, 0.5);

    this.sunMarker = this.add
      .circle(cx - barW * 0.5, barY, 5.5, 0xfff0b3, 1)
      .setStrokeStyle(1.5, 0xff8c24, 1);
  }

  private buildTopRightControls(): void {
    // Pause button
    const pauseX = GAME_WIDTH - 48;
    const pauseY = 48;

    const pauseBg = this.add
      .rectangle(pauseX, pauseY, 48, 48, 0x0b101a, 0.86)
      .setStrokeStyle(2, 0x475773, 0.9)
      .setInteractive({ useHandCursor: true });

    const pauseIcon = this.add
      .text(pauseX, pauseY, '| |', {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#e2ebf8',
      })
      .setOrigin(0.5);

    pauseBg.on('pointerover', () => {
      pauseBg.setFillStyle(0x1b263b, 0.95);
      pauseIcon.setColor('#ffe5ad');
    });
    pauseBg.on('pointerout', () => {
      pauseBg.setFillStyle(0x0b101a, 0.86);
      pauseIcon.setColor('#e2ebf8');
    });
    pauseBg.on('pointerdown', () => {
      audioManager.playSfx(AUDIO_KEYS.SFX_UI_CLICK);
      this.game.events.emit(EVENTS.TOGGLE_PAUSE);
    });

    // Flashlight status badge (clickable / tappable)
    const flX = GAME_WIDTH - 216;
    const flY = 48;

    this.flashlightBg = this.add
      .rectangle(flX, flY, 260, 48, 0x0b101a, 0.86)
      .setStrokeStyle(2, 0x3b4d68, 0.85)
      .setInteractive({ useHandCursor: true });

    this.flashlightDot = this.add.circle(flX - 108, flY, 6, 0x55647a, 1);

    this.flashlightText = this.add
      .text(flX + 10, flY, 'FIND FLASHLIGHT', {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#9fb2cc',
        letterSpacing: 1.5,
      })
      .setOrigin(0.5);

    this.flashlightBg.on('pointerdown', () => {
      this.game.events.emit(EVENTS.TOGGLE_FLASHLIGHT);
    });
  }

  private buildBottomWeaponHotbar(): void {
    const slots: Array<{ id: WeaponId; keyNum: string; name: string }> = [
      { id: 'shovel', keyNum: '1', name: 'SHOVEL' },
      { id: 'handgun', keyNum: '2', name: 'HANDGUN' },
      { id: 'shotgun', keyNum: '3', name: 'SHOTGUN' },
    ];

    const slotW = 166;
    const slotH = 62;
    const gap = 14;
    const totalW = slots.length * slotW + (slots.length - 1) * gap;
    const startX = GAME_WIDTH * 0.5 - totalW * 0.5 + slotW * 0.5;
    const y = GAME_HEIGHT - 48;

    this.weaponSlots = slots.map((spec, idx) => {
      const sx = startX + idx * (slotW + gap);

      const bg = this.add
        .rectangle(sx, y, slotW, slotH, 0x0b101a, 0.88)
        .setStrokeStyle(2, 0x384861, 0.85)
        .setInteractive({ useHandCursor: true });

      const keyBadge = this.add
        .text(sx - slotW * 0.5 + 14, y - 16, `[${spec.keyNum}]`, {
          fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
          fontSize: '12px',
          fontStyle: 'bold',
          color: '#889bb8',
        })
        .setOrigin(0, 0.5);

      const nameText = this.add
        .text(sx + 8, y - 12, spec.name, {
          fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
          fontSize: '15px',
          fontStyle: 'bold',
          color: '#e2ebf8',
          letterSpacing: 1.5,
        })
        .setOrigin(0.5);

      const ammoText = this.add
        .text(sx + 8, y + 14, spec.id === 'shovel' ? '∞' : 'LOCKED', {
          fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
          fontSize: '15px',
          fontStyle: 'bold',
          color: '#ffd166',
        })
        .setOrigin(0.5);

      bg.on('pointerdown', () => {
        this.game.events.emit(EVENTS.SELECT_WEAPON, spec.id);
      });

      return {
        id: spec.id,
        bg,
        keyBadge,
        nameText,
        ammoText,
      };
    });
  }

  private buildVirtualJoysticks(): void {
    this.joystickContainer = this.add.container(0, 0).setVisible(false).setDepth(20);

    // Left movement joystick visuals
    const leftOuter = this.add
      .circle(LEFT_JOY_X, LEFT_JOY_Y, JOY_RADIUS, 0x0c1320, 0.35)
      .setStrokeStyle(2.5, 0x8fb3de, 0.55);
    const leftInner = this.add
      .circle(LEFT_JOY_X, LEFT_JOY_Y, JOY_RADIUS * 0.45, 0x0c1320, 0.15)
      .setStrokeStyle(1, 0x8fb3de, 0.3);
    const leftLabel = this.add
      .text(LEFT_JOY_X, LEFT_JOY_Y + JOY_RADIUS + 20, 'MOVE', {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#9db8d8',
        letterSpacing: 2,
      })
      .setOrigin(0.5)
      .setAlpha(0.75);
    this.leftKnob = this.add
      .circle(LEFT_JOY_X, LEFT_JOY_Y, JOY_KNOB_RADIUS, 0xa8c8ee, 0.55)
      .setStrokeStyle(2, 0xe8f2ff, 0.8);

    // Right aim/fire joystick visuals
    this.rightRing = this.add
      .circle(RIGHT_JOY_X, RIGHT_JOY_Y, JOY_RADIUS, 0x1a120b, 0.35)
      .setStrokeStyle(2.5, 0xf2a341, 0.6);
    const rightInner = this.add
      .circle(RIGHT_JOY_X, RIGHT_JOY_Y, JOY_RADIUS * 0.45, 0x1a120b, 0.15)
      .setStrokeStyle(1, 0xf2a341, 0.35);
    const rightLabel = this.add
      .text(RIGHT_JOY_X, RIGHT_JOY_Y + JOY_RADIUS + 20, 'AIM / FIRE', {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#f2c17e',
        letterSpacing: 2,
      })
      .setOrigin(0.5)
      .setAlpha(0.8);
    this.rightKnob = this.add
      .circle(RIGHT_JOY_X, RIGHT_JOY_Y, JOY_KNOB_RADIUS, 0xf5ad45, 0.6)
      .setStrokeStyle(2, 0xfff0c7, 0.85);

    this.joystickContainer.add([
      leftOuter,
      leftInner,
      leftLabel,
      this.leftKnob,
      this.rightRing,
      rightInner,
      rightLabel,
      this.rightKnob,
    ]);

    // Multi-touch pointer handlers
    this.input.on('pointerdown', this.handleTouchDown, this);
    this.input.on('pointermove', this.handleTouchMove, this);
    this.input.on('pointerup', this.handleTouchUp, this);
    this.input.on('pointerupoutside', this.handleTouchUp, this);
    this.input.on('pointercancel', this.handleTouchUp, this);
  }

  private handleTouchDown(pointer: Phaser.Input.Pointer): void {
    if (!this.joystickContainer.visible || this.lastState?.isPaused) return;
    if (!pointer.wasTouch && !this.lastState?.isTouchDevice) return;

    // Ignore touches in the bottom-center weapon hotbar area
    if (pointer.y > GAME_HEIGHT - 95 && pointer.x > 420 && pointer.x < GAME_WIDTH - 420) {
      return;
    }

    // Left zone capture
    if (
      this.leftPointerId === null &&
      pointer.x < 400 &&
      pointer.y > GAME_HEIGHT - 360
    ) {
      this.leftPointerId = pointer.id;
      this.updateLeftJoystick(pointer.x, pointer.y);
      return;
    }

    // Right zone capture
    if (
      this.rightPointerId === null &&
      pointer.x > GAME_WIDTH - 400 &&
      pointer.y > GAME_HEIGHT - 360
    ) {
      this.rightPointerId = pointer.id;
      this.updateRightJoystick(pointer.x, pointer.y);
    }
  }

  private handleTouchMove(pointer: Phaser.Input.Pointer): void {
    if (pointer.id === this.leftPointerId) {
      this.updateLeftJoystick(pointer.x, pointer.y);
    } else if (pointer.id === this.rightPointerId) {
      this.updateRightJoystick(pointer.x, pointer.y);
    }
  }

  private handleTouchUp(pointer: Phaser.Input.Pointer): void {
    if (pointer.id === this.leftPointerId) {
      this.resetLeftJoystick();
    }
    if (pointer.id === this.rightPointerId) {
      this.resetRightJoystick();
    }
  }

  private updateLeftJoystick(px: number, py: number): void {
    const dx = px - LEFT_JOY_X;
    const dy = py - LEFT_JOY_Y;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, JOY_RADIUS);
    const angle = Math.atan2(dy, dx);

    const kx = LEFT_JOY_X + Math.cos(angle) * clamped;
    const ky = LEFT_JOY_Y + Math.sin(angle) * clamped;
    this.leftKnob.setPosition(kx, ky);

    const nx = dist > 0.001 ? (Math.cos(angle) * clamped) / JOY_RADIUS : 0;
    const ny = dist > 0.001 ? (Math.sin(angle) * clamped) / JOY_RADIUS : 0;
    this.game.events.emit(EVENTS.TOUCH_MOVE, { x: nx, y: ny });
  }

  private updateRightJoystick(px: number, py: number): void {
    const dx = px - RIGHT_JOY_X;
    const dy = py - RIGHT_JOY_Y;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, JOY_RADIUS);
    const angle = Math.atan2(dy, dx);

    const kx = RIGHT_JOY_X + Math.cos(angle) * clamped;
    const ky = RIGHT_JOY_Y + Math.sin(angle) * clamped;
    this.rightKnob.setPosition(kx, ky);

    const norm = clamped / JOY_RADIUS;
    const nx = dist > 0.001 ? Math.cos(angle) * norm : 0;
    const ny = dist > 0.001 ? Math.sin(angle) * norm : 0;
    const firing = norm >= 0.2;

    this.rightRing.setStrokeStyle(firing ? 3.5 : 2.5, firing ? 0xffcf6b : 0xf2a341, firing ? 0.95 : 0.6);

    this.game.events.emit(EVENTS.TOUCH_AIM, {
      x: nx,
      y: ny,
      active: true,
      firing,
    });
  }

  private resetLeftJoystick(): void {
    this.leftPointerId = null;
    this.leftKnob.setPosition(LEFT_JOY_X, LEFT_JOY_Y);
    this.game.events.emit(EVENTS.TOUCH_MOVE, { x: 0, y: 0 });
  }

  private resetRightJoystick(): void {
    this.rightPointerId = null;
    this.rightKnob.setPosition(RIGHT_JOY_X, RIGHT_JOY_Y);
    this.rightRing.setStrokeStyle(2.5, 0xf2a341, 0.6);
    this.game.events.emit(EVENTS.TOUCH_AIM, {
      x: 0,
      y: 0,
      active: false,
      firing: false,
    });
  }

  private buildPauseOverlay(): void {
    const cx = GAME_WIDTH * 0.5;
    const cy = GAME_HEIGHT * 0.5;

    this.pauseOverlay = this.add.container(0, 0).setDepth(50).setVisible(false);

    const dimmer = this.add
      .rectangle(cx, cy, GAME_WIDTH, GAME_HEIGHT, 0x04060c, 0.72)
      .setInteractive();

    const panel = this.add
      .rectangle(cx, cy, 420, 380, 0x111722, 0.96)
      .setStrokeStyle(2, 0xc98b44, 0.9);

    const title = this.add
      .text(cx, cy - 126, 'PAUSED', {
        fontFamily: '"Georgia", "Times New Roman", serif',
        fontSize: '40px',
        fontStyle: 'bold',
        color: '#ffe2ad',
        letterSpacing: 6,
      })
      .setOrigin(0.5);

    const divider = this.add.rectangle(cx, cy - 82, 300, 2, 0xc98b44, 0.45);

    this.pauseOverlay.add([dimmer, panel, title, divider]);

    const addBtn = (y: number, label: string, primary: boolean, onClick: () => void) => {
      const baseFill = primary ? 0x312315 : 0x1a2436;
      const hoverFill = primary ? 0x4b331c : 0x263550;
      const stroke = primary ? 0xf5ad45 : 0x5c7294;

      const bg = this.add
        .rectangle(cx, y, 270, 54, baseFill, 1)
        .setStrokeStyle(2, stroke, 0.9)
        .setInteractive({ useHandCursor: true });

      const text = this.add
        .text(cx, y, label, {
          fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
          fontSize: '20px',
          fontStyle: 'bold',
          color: primary ? '#fff0d1' : '#d8e3f5',
          letterSpacing: 3,
        })
        .setOrigin(0.5);

      bg.on('pointerover', () => {
        bg.setFillStyle(hoverFill, 1);
        text.setColor('#ffffff');
      });
      bg.on('pointerout', () => {
        bg.setFillStyle(baseFill, 1);
        text.setColor(primary ? '#fff0d1' : '#d8e3f5');
      });
      bg.on('pointerdown', () => {
        audioManager.playSfx(AUDIO_KEYS.SFX_UI_CLICK);
        onClick();
      });

      this.pauseOverlay.add([bg, text]);
    };

    addBtn(cy - 20, 'RESUME', true, () => {
      this.game.events.emit(EVENTS.TOGGLE_PAUSE);
    });

    addBtn(cy + 52, 'SETTINGS', false, () => {
      if (!this.scene.isActive('SettingsScene')) {
        this.scene.launch('SettingsScene');
        this.scene.bringToTop('SettingsScene');
      }
    });

    addBtn(cy + 124, 'MAIN MENU', false, () => {
      this.game.events.emit(EVENTS.QUIT_TO_MENU);
    });
  }

  private applyHUDState(state: HUDState): void {
    this.lastState = state;

    // 1. Health bar & kills
    const hpRatio = Phaser.Math.Clamp(state.hp / Math.max(1, state.maxHp), 0, 1);
    this.hpBarFill.width = 272 * hpRatio;
    const hpColor = hpRatio > 0.55 ? 0xd9453a : hpRatio > 0.3 ? 0xe87a24 : 0xe01e2b;
    this.hpBarFill.setFillStyle(hpColor, 1);
    this.hpText.setText(`HP ${state.hp} / ${state.maxHp}`);
    this.killsText.setText(`KILLS  ${state.kills}`);

    // 2. Sunrise countdown & horizon progress
    const mins = Math.floor(state.timeRemainingSec / 60);
    const secs = state.timeRemainingSec % 60;
    this.timerText.setText(`${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`);
    this.phaseText.setText(state.phaseName);

    const progress = Phaser.Math.Clamp(
      1 - state.timeRemainingSec / Math.max(1, state.totalDurationSec),
      0,
      1
    );
    const barW = 290;
    const barLeft = GAME_WIDTH * 0.5 - barW * 0.5;
    this.horizonFill.width = barW * progress;
    this.sunMarker.x = barLeft + barW * progress;

    // 3. Flashlight status
    if (!state.hasFlashlight) {
      this.flashlightText.setText('FIND FLASHLIGHT');
      this.flashlightText.setColor('#8fa3bf');
      this.flashlightDot.setFillStyle(0x4a5970, 1);
      this.flashlightBg.setStrokeStyle(2, 0x3b4d68, 0.8);
    } else if (state.flashlightOn) {
      this.flashlightText.setText(state.isTouchDevice ? 'FLASHLIGHT: ON' : '[F] FLASHLIGHT: ON');
      this.flashlightText.setColor('#a5f3fc');
      this.flashlightDot.setFillStyle(0x7ce8ff, 1);
      this.flashlightBg.setStrokeStyle(2, 0x7ce8ff, 0.95);
    } else {
      this.flashlightText.setText(state.isTouchDevice ? 'FLASHLIGHT: OFF' : '[F] FLASHLIGHT: OFF');
      this.flashlightText.setColor('#cbd5e1');
      this.flashlightDot.setFillStyle(0x64748b, 1);
      this.flashlightBg.setStrokeStyle(2, 0x526582, 0.85);
    }

    // 4. Weapon hotbar
    for (const slot of this.weaponSlots) {
      const unlocked = state.unlockedWeapons[slot.id];
      const active = state.activeWeapon === slot.id;

      if (!unlocked) {
        slot.bg.setFillStyle(0x090d15, 0.62);
        slot.bg.setStrokeStyle(1.5, 0x283447, 0.65);
        slot.nameText.setColor('#5d6e87');
        slot.keyBadge.setColor('#49586e');
        slot.ammoText.setText('LOCKED');
        slot.ammoText.setColor('#54647a');
      } else {
        slot.bg.setFillStyle(active ? 0x2b1e10 : 0x101826, 0.92);
        slot.bg.setStrokeStyle(active ? 2.5 : 1.5, active ? 0xf5ad45 : 0x4b5f7d, active ? 1 : 0.85);
        slot.nameText.setColor(active ? '#fff2d4' : '#d5e0f0');
        slot.keyBadge.setColor(active ? '#ffd166' : '#8da1bd');

        if (slot.id === 'shovel') {
          slot.ammoText.setText('∞');
          slot.ammoText.setColor(active ? '#ffe08a' : '#a9bdd6');
        } else {
          const count = state.ammo[slot.id];
          slot.ammoText.setText(`${count}`);
          slot.ammoText.setColor(count > 0 ? '#ffd166' : '#f87171');
        }
      }
    }

    // 5. Pause overlay & joysticks visibility
    this.pauseOverlay.setVisible(state.isPaused);
    const showJoysticks = state.isTouchDevice && !state.isPaused;
    if (!showJoysticks && this.joystickContainer.visible) {
      this.resetLeftJoystick();
      this.resetRightJoystick();
    }
    this.joystickContainer.setVisible(showJoysticks);
  }

  private cleanup(): void {
    this.game.events.off(EVENTS.HUD_UPDATE, this.onHudUpdate);
    this.input.off('pointerdown', this.handleTouchDown, this);
    this.input.off('pointermove', this.handleTouchMove, this);
    this.input.off('pointerup', this.handleTouchUp, this);
    this.input.off('pointerupoutside', this.handleTouchUp, this);
    this.input.off('pointercancel', this.handleTouchUp, this);
    this.leftPointerId = null;
    this.rightPointerId = null;
  }
}

import Phaser from 'phaser';
import { AUDIO_KEYS, EVENTS, GAME_HEIGHT, GAME_WIDTH } from '../config/constants';
import { audioManager } from '../systems/AudioManager';
import { settingsManager } from '../systems/SettingsManager';

interface SliderControl {
  trackX: number;
  trackWidth: number;
  fill: Phaser.GameObjects.Rectangle;
  knob: Phaser.GameObjects.Arc;
  valueText: Phaser.GameObjects.Text;
  onChange: (value: number, fromDrag: boolean) => void;
}

export class SettingsScene extends Phaser.Scene {
  private activeSlider: SliderControl | null = null;
  private activePointerId: number | null = null;
  private lastPreviewSfxMs = 0;

  private displayBtnBg?: Phaser.GameObjects.Rectangle;
  private displayBtnText?: Phaser.GameObjects.Text;
  private unsubscribeSettings: (() => void) | null = null;
  private onEscKey?: (ev: KeyboardEvent) => void;

  constructor() {
    super({ key: 'SettingsScene' });
  }

  public create(): void {
    void settingsManager.syncFullscreenState();

    const cx = GAME_WIDTH * 0.5;
    const cy = GAME_HEIGHT * 0.5;

    // Dimmer backdrop blocking input to underlying scenes
    const backdrop = this.add
      .rectangle(cx, cy, GAME_WIDTH, GAME_HEIGHT, 0x04060c, 0.78)
      .setInteractive();
    backdrop.on('pointerdown', () => {
      // Absorb clicks outside modal
    });

    const panelW = 640;
    const panelH = 480;

    // Outer shadow & alpine-slate wood panel
    this.add.rectangle(cx + 6, cy + 8, panelW + 8, panelH + 8, 0x020307, 0.65);

    const panelBg = this.add
      .rectangle(cx, cy, panelW, panelH, 0x111722, 0.97)
      .setStrokeStyle(2, 0xc98b44, 0.85);
    panelBg.setInteractive();

    // Inner subtle frame
    this.add
      .rectangle(cx, cy, panelW - 22, panelH - 22, 0x161f2e, 0.45)
      .setStrokeStyle(1, 0x384863, 0.6);

    // Header
    this.add
      .text(cx, cy - 186, 'SETTINGS', {
        fontFamily: '"Georgia", "Times New Roman", serif',
        fontSize: '36px',
        fontStyle: 'bold',
        color: '#ffe2ad',
        letterSpacing: 6,
      })
      .setOrigin(0.5);

    // Amber divider line
    this.add.rectangle(cx, cy - 144, panelW - 110, 2, 0xc98b44, 0.45);

    // SFX Volume Slider
    this.createSlider(
      cx,
      cy - 86,
      'SFX VOLUME',
      settingsManager.sfxVolume,
      (val, fromDrag) => {
        settingsManager.setSfxVolume(val);
        this.game.events.emit(EVENTS.SETTINGS_CHANGED, settingsManager.getSettings());
        const now = this.time.now;
        if (!fromDrag || now - this.lastPreviewSfxMs > 110) {
          this.lastPreviewSfxMs = now;
          audioManager.playSfx(AUDIO_KEYS.SFX_UI_CLICK, { volume: 0.75 });
        }
      }
    );

    // Music Volume Slider
    this.createSlider(
      cx,
      cy + 4,
      'MUSIC VOLUME',
      settingsManager.musicVolume,
      (val) => {
        settingsManager.setMusicVolume(val);
        this.game.events.emit(EVENTS.SETTINGS_CHANGED, settingsManager.getSettings());
      }
    );

    // Display Mode Row
    const displayY = cy + 92;
    this.add
      .text(cx - 245, displayY, 'DISPLAY MODE', {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#d4dfef',
        letterSpacing: 2,
      })
      .setOrigin(0, 0.5);

    if (settingsManager.isDesktop()) {
      const btnX = cx + 135;
      this.displayBtnBg = this.add
        .rectangle(btnX, displayY, 220, 44, 0x1d293d, 1)
        .setStrokeStyle(2, 0xc98b44, 0.85)
        .setInteractive({ useHandCursor: true });

      this.displayBtnText = this.add
        .text(btnX, displayY, this.getDisplayModeLabel(), {
          fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
          fontSize: '16px',
          fontStyle: 'bold',
          color: '#ffe2ad',
          letterSpacing: 2,
        })
        .setOrigin(0.5);

      this.displayBtnBg.on('pointerover', () => {
        this.displayBtnBg?.setFillStyle(0x283852, 1);
      });
      this.displayBtnBg.on('pointerout', () => {
        this.displayBtnBg?.setFillStyle(0x1d293d, 1);
      });
      this.displayBtnBg.on('pointerdown', () => {
        audioManager.playSfx(AUDIO_KEYS.SFX_UI_CLICK);
        const next = !settingsManager.fullscreen;
        void settingsManager.setFullscreen(next).then(() => {
          this.refreshDisplayModeLabel();
          this.game.events.emit(EVENTS.SETTINGS_CHANGED, settingsManager.getSettings());
        });
      });

      this.unsubscribeSettings = settingsManager.onChange(() => {
        this.refreshDisplayModeLabel();
      });
    } else {
      this.add
        .rectangle(cx + 125, displayY, 240, 42, 0x141d2b, 0.9)
        .setStrokeStyle(1, 0x3b4d68, 0.8);

      this.add
        .text(cx + 125, displayY, 'DISPLAY: LANDSCAPE MOBILE', {
          fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
          fontSize: '13px',
          fontStyle: 'bold',
          color: '#9db1cc',
          letterSpacing: 1,
        })
        .setOrigin(0.5);
    }

    // Close / Back Button
    const closeY = cy + 178;
    const closeBg = this.add
      .rectangle(cx, closeY, 220, 50, 0x263247, 1)
      .setStrokeStyle(2, 0xe5a44d, 0.95)
      .setInteractive({ useHandCursor: true });

    const closeLabel = this.add
      .text(cx, closeY, 'BACK', {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: '20px',
        fontStyle: 'bold',
        color: '#fff0d1',
        letterSpacing: 4,
      })
      .setOrigin(0.5);

    closeBg.on('pointerover', () => {
      closeBg.setFillStyle(0x364663, 1);
      closeLabel.setColor('#ffffff');
    });
    closeBg.on('pointerout', () => {
      closeBg.setFillStyle(0x263247, 1);
      closeLabel.setColor('#fff0d1');
    });
    closeBg.on('pointerdown', () => {
      audioManager.playSfx(AUDIO_KEYS.SFX_UI_CLICK);
      this.closeOverlay();
    });

    // Global drag handling for sliders
    this.input.on('pointermove', this.handlePointerMove, this);
    this.input.on('pointerup', this.handlePointerUp, this);
    this.input.on('pointerupoutside', this.handlePointerUp, this);

    // Esc key closes overlay
    const kb = this.input.keyboard;
    if (kb) {
      this.onEscKey = (ev: KeyboardEvent) => {
        if (ev.code === 'Escape' && !ev.repeat) {
          ev.stopPropagation();
          audioManager.playSfx(AUDIO_KEYS.SFX_UI_CLICK);
          this.closeOverlay();
        }
      };
      kb.on('keydown', this.onEscKey);
    }

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
  }

  private createSlider(
    cx: number,
    y: number,
    label: string,
    initialValue: number,
    onChange: (value: number, fromDrag: boolean) => void
  ): void {
    const labelX = cx - 245;
    const trackWidth = 280;
    const trackX = cx - 35;

    this.add
      .text(labelX, y, label, {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#d4dfef',
        letterSpacing: 2,
      })
      .setOrigin(0, 0.5);

    // Track background
    this.add
      .rectangle(trackX + trackWidth * 0.5, y, trackWidth, 12, 0x0a0f18, 1)
      .setStrokeStyle(1, 0x3b4d68, 0.9);

    const fill = this.add
      .rectangle(trackX, y, trackWidth * initialValue, 10, 0xe89b3c, 1)
      .setOrigin(0, 0.5);

    const knob = this.add
      .circle(trackX + trackWidth * initialValue, y, 13, 0xffe4b5, 1)
      .setStrokeStyle(2, 0x6e3d10, 1);

    const valueText = this.add
      .text(trackX + trackWidth + 24, y, `${Math.round(initialValue * 100)}%`, {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: '17px',
        fontStyle: 'bold',
        color: '#ffd996',
      })
      .setOrigin(0, 0.5);

    const slider: SliderControl = {
      trackX,
      trackWidth,
      fill,
      knob,
      valueText,
      onChange,
    };

    // Generous hit zone for mouse & touch
    const hitZone = this.add
      .zone(trackX + trackWidth * 0.5, y, trackWidth + 32, 46)
      .setInteractive({ useHandCursor: true });

    hitZone.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      this.activeSlider = slider;
      this.activePointerId = pointer.id;
      this.updateSliderFromPointer(slider, pointer.x, false);
    });
  }

  private handlePointerMove(pointer: Phaser.Input.Pointer): void {
    if (!this.activeSlider || this.activePointerId !== pointer.id) {
      return;
    }
    this.updateSliderFromPointer(this.activeSlider, pointer.x, true);
  }

  private handlePointerUp(pointer: Phaser.Input.Pointer): void {
    if (this.activePointerId === pointer.id) {
      this.activeSlider = null;
      this.activePointerId = null;
    }
  }

  private updateSliderFromPointer(
    slider: SliderControl,
    pointerX: number,
    fromDrag: boolean
  ): void {
    const ratio = Phaser.Math.Clamp((pointerX - slider.trackX) / slider.trackWidth, 0, 1);
    slider.fill.width = slider.trackWidth * ratio;
    slider.knob.x = slider.trackX + slider.trackWidth * ratio;
    slider.valueText.setText(`${Math.round(ratio * 100)}%`);
    slider.onChange(ratio, fromDrag);
  }

  private getDisplayModeLabel(): string {
    return settingsManager.fullscreen ? 'FULLSCREEN' : 'WINDOWED';
  }

  private refreshDisplayModeLabel(): void {
    if (this.displayBtnText && this.displayBtnText.active) {
      this.displayBtnText.setText(this.getDisplayModeLabel());
    }
  }

  private closeOverlay(): void {
    this.game.events.emit(EVENTS.CLOSE_SETTINGS);
    this.scene.stop();
  }

  private cleanup(): void {
    this.input.off('pointermove', this.handlePointerMove, this);
    this.input.off('pointerup', this.handlePointerUp, this);
    this.input.off('pointerupoutside', this.handlePointerUp, this);
    if (this.onEscKey && this.input.keyboard) {
      this.input.keyboard.off('keydown', this.onEscKey);
      this.onEscKey = undefined;
    }
    if (this.unsubscribeSettings) {
      this.unsubscribeSettings();
      this.unsubscribeSettings = null;
    }
    this.activeSlider = null;
    this.activePointerId = null;
  }
}

import Phaser from 'phaser';
import { GAME_W, GAME_H, NIGHT_MS, PLAYER } from '../config.js';
import { makeLabel, UI } from '../ui/widgets.js';
import { audio } from '../systems/AudioManager.js';

const MARGIN = 24;
const WEAPON_ORDER = ['shovel', 'handgun', 'shotgun'];
const WEAPON_NAMES = { shovel: 'Shovel', handgun: 'Handgun', shotgun: 'Shotgun' };

function fmtTime(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * All in-game HUD visuals. Pure view: HudScene feeds it via the set* methods.
 * Depths: 10 (panels) .. 30 (messages) .. 90 (vignettes). Joysticks/touch
 * buttons live at 50-61 in InputManager, pause overlay at 100+, crosshair 200.
 */
export default class Hud {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.isTouch = !!opts.isTouch;
    this.inset = MARGIN + (opts.sideInset || 0);
    this.hp = PLAYER.maxHp; this.maxHp = PLAYER.maxHp; this.hpShown = 1;
    this.owned = new Set(['shovel']);
    this.weaponKey = 'shovel';
    this.flashOwned = false; this.flashOn = false;
    this.progress = 0; this.dawnShown = false;
    this.messages = [];
    this.root = scene.add.container(0, 0).setDepth(10);

    this._buildHealth();
    this._buildWeapon();
    this._buildNight();
    this._buildKills();
    this._buildMessages();
    this._buildOverlays();
    if (!this.isTouch) this._buildHint();
  }

  // -------------------------------------------------------------- builders
  _panel(x, y, w, h, alpha = 0.78) {
    const p = this.scene.add.nineslice(x, y, 'ui_panel', undefined, w, h, 24, 24, 24, 24).setOrigin(0).setAlpha(alpha);
    this.root.add(p);
    return p;
  }

  _buildHealth() {
    const s = this.scene;
    const x = this.inset, y = MARGIN;
    const c = s.add.container(x, y);
    this.root.add(c);
    c.add(s.add.nineslice(0, 0, 'ui_panel', undefined, 392, 56, 24, 24, 24, 24).setOrigin(0).setAlpha(0.78));
    this.heart = s.add.image(30, 28, 'icon_heart').setDisplaySize(30, 30);
    c.add(this.heart);
    c.add(s.add.image(56, 14, 'ui_bar_bg').setOrigin(0).setDisplaySize(320, 28));
    this.hpFill = s.add.image(56, 14, 'ui_bar_fill').setOrigin(0).setDisplaySize(320, 28);
    c.add(this.hpFill);
    this.hpText = makeLabel(s, 56 + 160, 28, '100', { font: 'mono', size: 18, color: UI.color.parchment, origin: 0.5, bold: true, stroke: '#000', strokeThickness: 3 });
    c.add(this.hpText);
    this.healthBox = c;
    this._applyHp(1);
  }

  _buildWeapon() {
    const s = this.scene;
    const x = this.inset, y = MARGIN + 56 + 10;
    const c = s.add.container(x, y);
    this.root.add(c);
    c.add(s.add.nineslice(0, 0, 'ui_panel', undefined, 392, 84, 24, 24, 24, 24).setOrigin(0).setAlpha(0.78));
    this.weaponIcon = s.add.image(46, 42, 'icon_shovel').setDisplaySize(56, 56);
    c.add(this.weaponIcon);
    this.weaponName = makeLabel(s, 88, 24, 'Shovel', { font: 'heading', size: 20, color: UI.color.parchment, origin: [0, 0.5] });
    c.add(this.weaponName);
    this.ammoText = makeLabel(s, 88, 56, '∞', { font: 'mono', size: 26, color: UI.color.amber, origin: [0, 0.5] });
    c.add(this.ammoText);
    // owned weapons row (small dim icons)
    this.ownedIcons = {};
    WEAPON_ORDER.forEach((k, i) => {
      const img = s.add.image(222 + i * 38, 42, `icon_${k}`).setDisplaySize(30, 30).setAlpha(0.25);
      c.add(img);
      this.ownedIcons[k] = img;
      const num = makeLabel(s, 222 + i * 38, 70, String(i + 1), { font: 'mono', size: 11, color: UI.color.muted, origin: 0.5 });
      c.add(num);
      if (this.isTouch) num.setVisible(false);
    });
    // flashlight indicator
    c.add(s.add.rectangle(336, 42, 1, 56, 0xffffff, 0.12));
    this.flashIcon = s.add.image(364, 42, 'icon_flashlight').setDisplaySize(40, 40).setAlpha(0.2);
    c.add(this.flashIcon);
    this.flashGlow = s.add.image(364, 42, 'light_radial').setDisplaySize(110, 110).setTint(0xfff2c0).setAlpha(0).setBlendMode(Phaser.BlendModes.ADD);
    c.add(this.flashGlow);
    this.weaponBox = c;
    this._applyWeapon();
  }

  _buildNight() {
    const s = this.scene;
    const w = 440, cx = GAME_W / 2, y = MARGIN + 18;
    const c = s.add.container(cx, y);
    this.root.add(c);
    c.add(s.add.nineslice(0, 2, 'ui_panel', undefined, w + 110, 80, 24, 24, 24, 24).setOrigin(0.5, 0).setAlpha(0.78));
    const trackY = 22;
    const g = s.add.graphics();
    g.fillStyle(0x000000, 0.55).fillRoundedRect(-w / 2, trackY - 5, w, 10, 5);
    g.lineStyle(1, 0xffffff, 0.12).strokeRoundedRect(-w / 2, trackY - 5, w, 10, 5);
    c.add(g);
    this.nightFill = s.add.graphics();
    c.add(this.nightFill);
    c.add(s.add.image(-w / 2 - 28, trackY, 'icon_moon').setDisplaySize(28, 28));
    c.add(s.add.image(w / 2 + 28, trackY, 'icon_sun').setDisplaySize(28, 28));
    this.nightGlow = s.add.image(-w / 2, trackY, 'light_radial').setDisplaySize(64, 64).setTint(0xffd27a).setAlpha(0.9).setBlendMode(Phaser.BlendModes.ADD);
    c.add(this.nightGlow);
    this.nightMarker = s.add.circle(-w / 2, trackY, 6, 0xfff0c8, 1);
    c.add(this.nightMarker);
    this.timeText = makeLabel(s, 0, 56, fmtTime(NIGHT_MS), { font: 'mono', size: 26, color: UI.color.parchment, origin: 0.5, bold: true });
    c.add(this.timeText);
    this.nightW = w;
    this.nightBox = c;
    s.tweens.add({ targets: this.nightGlow, alpha: 0.55, scaleX: this.nightGlow.scaleX * 1.25, scaleY: this.nightGlow.scaleY * 1.25, duration: 1200, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    this._applyTime(NIGHT_MS, 0);
  }

  _buildKills() {
    const s = this.scene;
    const right = GAME_W - this.inset - (this.isTouch ? 56 + 16 : 0);
    const c = s.add.container(right, MARGIN);
    this.root.add(c);
    c.add(s.add.nineslice(0, 0, 'ui_panel', undefined, 150, 56, 24, 24, 24, 24).setOrigin(1, 0).setAlpha(0.78));
    c.add(s.add.image(-150 + 30, 28, 'icon_skull').setDisplaySize(30, 30));
    this.killText = makeLabel(s, -22, 28, '0', { font: 'mono', size: 28, color: UI.color.parchment, origin: [1, 0.5], bold: true });
    c.add(this.killText);
    this.killsBox = c;
  }

  _buildMessages() {
    this.msgLayer = this.scene.add.container(GAME_W / 2, GAME_H * 0.34).setDepth(30);
  }

  _buildOverlays() {
    const s = this.scene;
    this.dmgVig = s.add.image(GAME_W / 2, GAME_H / 2, 'vignette').setDisplaySize(GAME_W, GAME_H).setTint(0xff2a1a).setAlpha(0).setDepth(90);
    this.lowVig = s.add.image(GAME_W / 2, GAME_H / 2, 'vignette').setDisplaySize(GAME_W, GAME_H).setTint(0xff1010).setAlpha(0).setDepth(89);
  }

  _buildHint() {
    const s = this.scene;
    this.hint = makeLabel(s, this.inset, GAME_H - MARGIN, 'WASD move  ·  Mouse aim  ·  LMB / Space attack  ·  Q / 1-3 weapons  ·  F flashlight  ·  Esc pause', {
      font: 'body', size: 15, color: UI.color.muted, origin: [0, 1],
    }).setDepth(10).setAlpha(0.9);
    s.tweens.add({ targets: this.hint, alpha: 0, delay: 8000, duration: 1200, onComplete: () => this.hint && this.hint.destroy() });
  }

  // ------------------------------------------------------------------ hp
  setHp(hp, max) {
    const prev = this.hp;
    this.hp = Phaser.Math.Clamp(hp, 0, max || this.maxHp);
    if (max) this.maxHp = max;
    const target = this.maxHp > 0 ? this.hp / this.maxHp : 0;
    const s = this.scene;
    s.tweens.killTweensOf(this);
    s.tweens.add({ targets: this, hpShown: target, duration: 260, ease: 'Quad.easeOut', onUpdate: () => this._applyHp(this.hpShown) });
    this.hpText.setText(`${Math.round(this.hp)}`);
    if (hp > prev) {
      s.tweens.add({ targets: this.heart, scaleX: this.heart.scaleX * 1.3, scaleY: this.heart.scaleY * 1.3, duration: 120, yoyo: true });
    }
  }

  _applyHp(ratio) {
    const r = Phaser.Math.Clamp(ratio, 0, 1);
    this.hpFill.setCrop(0, 0, Math.max(0, this.hpFill.width * r), this.hpFill.height);
    // green -> amber -> red
    const green = Phaser.Display.Color.ValueToColor(0x6fd36f);
    const amber = Phaser.Display.Color.ValueToColor(0xffb347);
    const red = Phaser.Display.Color.ValueToColor(0xe2362e);
    const col = r > 0.5
      ? Phaser.Display.Color.Interpolate.ColorWithColor(amber, green, 100, Math.round((r - 0.5) * 200))
      : Phaser.Display.Color.Interpolate.ColorWithColor(red, amber, 100, Math.round(r * 200));
    this.hpFill.setTint(Phaser.Display.Color.GetColor(col.r, col.g, col.b));
    this.hpText.setColor(r < 0.3 ? '#ffd0d0' : UI.color.parchment);
  }

  // -------------------------------------------------------------- weapon
  setWeapon(key, ammo) {
    if (key) this.owned.add(key);
    const changed = key !== this.weaponKey;
    this.weaponKey = key || this.weaponKey;
    this.ammo = ammo;
    this._applyWeapon();
    if (changed) {
      this.scene.tweens.add({ targets: this.weaponIcon, scaleX: this.weaponIcon.scaleX * 1.25, scaleY: this.weaponIcon.scaleY * 1.25, duration: 110, yoyo: true, ease: 'Quad.easeOut' });
    }
  }

  _applyWeapon() {
    const k = this.weaponKey;
    const tex = `icon_${k}`;
    if (this.scene.textures.exists(tex)) this.weaponIcon.setTexture(tex).setDisplaySize(56, 56);
    this.weaponName.setText(WEAPON_NAMES[k] || k);
    const a = this.ammo;
    const infinite = a === null || a === undefined;
    this.ammoText.setText(infinite ? '∞' : String(a));
    this.ammoText.setColor(!infinite && a <= 0 ? UI.color.red : (!infinite && a <= 6 ? '#ffd27a' : UI.color.amber));
    for (const [wk, img] of Object.entries(this.ownedIcons)) {
      img.setAlpha(wk === k ? 1 : (this.owned.has(wk) ? 0.6 : 0.18));
      if (wk === k) img.setTint(0xffe6b0); else img.clearTint();
    }
  }

  setFlashlight(on) {
    this.flashOn = !!on;
    if (on) this.flashOwned = true;
    this._applyFlash();
  }

  setFlashlightOwned(owned) {
    if (this.flashOwned === !!owned) return;
    this.flashOwned = !!owned;
    this._applyFlash();
  }

  _applyFlash() {
    const owned = this.flashOwned, on = this.flashOn && owned;
    this.flashIcon.setAlpha(on ? 1 : (owned ? 0.55 : 0.2));
    if (on) this.flashIcon.setTint(0xfff2c0); else this.flashIcon.clearTint();
    this.scene.tweens.killTweensOf(this.flashGlow);
    this.scene.tweens.add({ targets: this.flashGlow, alpha: on ? 0.75 : 0, duration: 180 });
  }

  // ---------------------------------------------------------------- time
  setTime(elapsedMs, progress01) {
    this.progress = Phaser.Math.Clamp(progress01 ?? elapsedMs / NIGHT_MS, 0, 1);
    this._applyTime(NIGHT_MS - elapsedMs, this.progress);
    if (!this.dawnShown && this.progress >= 0.85) {
      this.dawnShown = true;
      this.message('The sky is brightening...');
      audio.play('dawn', { volume: 0.9 });
    }
  }

  _applyTime(remainingMs, p) {
    const w = this.nightW;
    const x = -w / 2 + p * w;
    this.nightMarker.x = x;
    this.nightGlow.x = x;
    const col = Phaser.Display.Color.Interpolate.ColorWithColor(
      Phaser.Display.Color.ValueToColor(0x6a7fe0), Phaser.Display.Color.ValueToColor(0xffb347), 100, Math.round(p * 100));
    const tint = Phaser.Display.Color.GetColor(col.r, col.g, col.b);
    this.nightFill.clear();
    this.nightFill.fillStyle(tint, 0.85).fillRoundedRect(-w / 2, 22 - 4, Math.max(8, p * w), 8, 4);
    this.nightGlow.setTint(tint);
    this.timeText.setText(fmtTime(remainingMs));
    this.timeText.setColor(remainingMs <= 30000 ? UI.color.amber : UI.color.parchment);
  }

  setAmbient(rgb) { this.ambient = rgb; }

  // --------------------------------------------------------------- kills
  setKills(n) {
    this.killText.setText(String(n));
    this.scene.tweens.killTweensOf(this.killText);
    this.killText.setScale(1.35);
    this.scene.tweens.add({ targets: this.killText, scaleX: 1, scaleY: 1, duration: 180, ease: 'Back.easeOut' });
  }

  // ------------------------------------------------------------ messages
  message(text, opts = {}) {
    const s = this.scene;
    const t = makeLabel(s, 0, 0, text, { font: 'heading', size: opts.size || 34, color: opts.color || UI.color.parchment, origin: 0.5, align: 'center', stroke: '#000', strokeThickness: 4, shadowBlur: 8 });
    this.msgLayer.add(t);
    // push older messages up (absolute slots so overlapping pushes never fight)
    for (const m of this.messages) {
      m.slot = (m.slot || 0) + 1;
      s.tweens.add({ targets: m, y: -44 * m.slot, duration: 160, ease: 'Quad.easeOut' });
    }
    t.slot = 0;
    this.messages.push(t);
    t.setScale(0.6).setAlpha(0);
    s.tweens.add({ targets: t, scaleX: 1, scaleY: 1, alpha: 1, duration: 220, ease: 'Back.easeOut' });
    s.tweens.add({ targets: t, alpha: 0, delay: 220 + (opts.hold ?? 1600), duration: 420, ease: 'Quad.easeIn', onComplete: () => {
      this.messages = this.messages.filter((m) => m !== t);
      t.destroy();
    } });
    return t;
  }

  damage() {
    const s = this.scene;
    s.tweens.killTweensOf(this.dmgVig);
    this.dmgVig.setAlpha(0.5);
    s.tweens.add({ targets: this.dmgVig, alpha: 0, duration: 350, ease: 'Quad.easeOut' });
    s.cameras.main.shake(130, 0.004);
    s.tweens.add({ targets: this.heart, scaleX: this.heart.scaleX * 0.8, scaleY: this.heart.scaleY * 0.8, duration: 70, yoyo: true });
  }

  // ---------------------------------------------------------------- loop
  update(time) {
    const ratio = this.maxHp > 0 ? this.hp / this.maxHp : 1;
    if (ratio < 0.3 && this.hp > 0) {
      const k = (0.3 - ratio) / 0.3;                 // 0..1 as hp falls
      const pulse = 0.5 + 0.5 * Math.sin(time / 170);
      this.lowVig.setAlpha(0.18 + 0.32 * pulse * (0.4 + 0.6 * k));
      this.heart.setScale((30 / this.heart.width) * (1 + 0.12 * pulse));
    } else if (this.lowVig.alpha > 0) {
      this.lowVig.setAlpha(Math.max(0, this.lowVig.alpha - 0.02));
    }
  }

  setVisible(v) {
    this.root.setVisible(v);
    this.msgLayer.setVisible(v);
    if (this.hint) this.hint.setVisible(v);
  }

  destroy() {
    this.root.destroy();
    this.msgLayer.destroy();
    this.dmgVig.destroy();
    this.lowVig.destroy();
    if (this.hint) this.hint.destroy();
  }
}

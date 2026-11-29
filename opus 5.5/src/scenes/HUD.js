import Phaser from 'phaser';
import { SCENES, EVT, REG, WEAPONS, WEAPON_ORDER, RUN_SECONDS, PLAYER } from '../game/constants.js';
import { isTouch } from '../game/platform.js';
import { VirtualJoystick } from '../input/VirtualJoystick.js';
import { addPanel, setPanelVariant } from '../ui/Panel.js';
import { uiTex, weaponIcon, flashlightIcon, canvas } from '../ui/uiTextures.js';
import { makeText, uiK, safeInsets, fmtTime, UI, FONT_TITLE, FONT_BODY, sfx, onResize } from '../ui/theme.js';

// HUD — runs in parallel above Game. Listens to EVT.* on game.events; in touch mode renders the
// twin-stick joysticks and writes them into game.registry[REG.TOUCH] every frame.
// Test standalone: ?scene=HUD&demo=1  (add &touch=1 for touch layout).

const SKY_KEYS = [ // dawn widget sky colours (top, bottom) keyed by t
    [0.0, 0x070a1e, 0x182050], [0.55, 0x0d1030, 0x2a2a60], [0.8, 0x2a2050, 0x6a4070],
    [0.92, 0x4a3a70, 0xd07a5a], [1.0, 0x6a8ad0, 0xffc890]
];

function lerpColor(a, b, t) {
    const r = ((a >> 16) & 255) + ((((b >> 16) & 255) - ((a >> 16) & 255)) * t);
    const g = ((a >> 8) & 255) + ((((b >> 8) & 255) - ((a >> 8) & 255)) * t);
    const bl = (a & 255) + (((b & 255) - (a & 255)) * t);
    return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
}
function skyAt(t, idx) {
    for (let i = 1; i < SKY_KEYS.length; i++) {
        if (t <= SKY_KEYS[i][0]) {
            const a = SKY_KEYS[i - 1], b = SKY_KEYS[i];
            return lerpColor(a[idx], b[idx], (t - a[0]) / (b[0] - a[0]));
        }
    }
    return SKY_KEYS[SKY_KEYS.length - 1][idx];
}
const toHexNum = (c) => (typeof c === 'number' ? c : typeof c === 'string' ? parseInt(c.replace('#', ''), 16) : 0xe8e0cc);
const toCss = (n) => '#' + (n >>> 0).toString(16).padStart(6, '0');

function hurtTex(scene) {
    const key = 'uifb_hurt_edges';
    if (!scene.textures.exists(key)) {
        const [c, g] = canvas(512, 320);
        const gr = g.createRadialGradient(256, 160, 90, 256, 160, 320);
        gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.15)'); gr.addColorStop(1, 'rgba(255,255,255,1)');
        g.fillStyle = gr; g.fillRect(0, 0, 512, 320);
        scene.textures.addCanvas(key, c);
    }
    return key;
}

export class HUD extends Phaser.Scene {
    constructor() { super(SCENES.HUD); }

    init() {
        this.hp = PLAYER.maxHp; this.maxHp = PLAYER.maxHp;
        this.shownHp = this.hp; this.ghostHp = this.hp; this.ghostDelay = 0;
        this.t01 = 0; this.secondsLeft = RUN_SECONDS;
        this.weapon = 'shovel';
        this.owned = { shovel: true, handgun: false, shotgun: false };
        this.ammoBy = { shovel: Infinity, handgun: 0, shotgun: 0 };
        this.kills = 0;
        this.hasFlashlight = false;
        this.ended = false;
        this.bannerQueue = []; this.bannerBusy = false;
        this.toasts = [];
        this.lowHp = false;
        this.flashT = 0;
        this.demo = new URLSearchParams(location.search).get('demo') === '1' && !this.scene.isActive(SCENES.GAME);
    }

    create() {
        const reg = this.game.registry;
        this.touch = reg.get(REG.TOUCH);
        if (!this.touch) {
            this.touch = { move: { x: 0, y: 0, active: false }, aim: { x: 0, y: 0, active: false, mag: 0 }, weaponPressed: false, pausePressed: false };
            reg.set(REG.TOUCH, this.touch);
        }

        if (this.demo) this.buildDemoBackground();
        this.buildStatic();
        this.layout();
        onResize(this, () => this.layout(), 30);

        // ---- events ----
        const ev = this.game.events;
        this.handlers = {
            [EVT.HP_CHANGED]: (hp, max) => this.onHp(hp, max),
            [EVT.WEAPON_CHANGED]: (d) => this.onWeapon(d),
            [EVT.AMMO_CHANGED]: (d) => this.onAmmo(d),
            [EVT.KILLS_CHANGED]: (n) => this.onKills(n),
            [EVT.TIME]: (t, s) => this.onTime(t, s),
            [EVT.BANNER]: (text) => this.showBanner(text),
            [EVT.TOAST]: (text, col) => this.showToast(text, col),
            [EVT.FLASHLIGHT]: (on) => this.onFlashlight(on !== false),
            [EVT.GAME_END]: (d) => this.onGameEnd(d)
        };
        for (const [k, fn] of Object.entries(this.handlers)) ev.on(k, fn, this);
        const onPause = () => { this.resetTouch(); this.input.setDefaultCursor('default'); };
        const onResume = () => { this.resetTouch(); if (!isTouch && !this.ended) this.input.setDefaultCursor('none'); };
        this.events.on('pause', onPause);
        this.events.on('resume', onResume);
        this.events.on('sleep', onPause);
        this.events.on('wake', onResume);
        this.events.once('shutdown', () => {
            for (const [k, fn] of Object.entries(this.handlers)) ev.off(k, fn, this);
            this.events.off('pause', onPause); this.events.off('resume', onResume);
            this.events.off('sleep', onPause); this.events.off('wake', onResume);
            this.input.setDefaultCursor('default');
            this.resetTouch();
            if (this.sticks) this.sticks.forEach((s) => s.destroy());
            this.sticks = null;
        });

        if (!isTouch) this.input.setDefaultCursor('none');
        this.showHint();
        if (this.demo) this.runDemo();
        this.game.events.emit('opg-hud-ready');
    }

    // ------------------------------------------------------------------ build
    buildStatic() {
        const radial = uiTex(this, 'light_radial');
        // screen-edge damage / low-hp vignette
        this.hurt = this.add.image(0, 0, hurtTex(this)).setOrigin(0).setTint(0xc01810).setAlpha(0).setDepth(0);

        // --- health ---
        this.hpPanel = null; // created in layout (size depends on k)
        this.hpGfx = this.add.graphics().setDepth(11);
        this.heart = this.add.image(0, 0, uiTex(this, 'icon_heart')).setDepth(12);
        this.hpText = makeText(this, 0, 0, '', { size: 22, font: FONT_BODY }).setDepth(13);

        // --- kills / flashlight ---
        this.skull = this.add.image(0, 0, uiTex(this, 'icon_skull')).setDepth(12);
        this.killText = makeText(this, 0, 0, '0', { size: 30, origin: [0, 0.5] }).setDepth(12);
        this.flashIcon = this.add.image(0, 0, flashlightIcon(this)).setDepth(12).setVisible(false);
        this.flashGlow = this.add.image(0, 0, radial).setTint(0xfff0b0).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0).setDepth(11).setVisible(false);

        // --- dawn widget ---
        this.dawnGfx = this.add.graphics().setDepth(11);
        this.sunGlow = this.add.image(0, 0, radial).setTint(0xffa040).setBlendMode(Phaser.BlendModes.ADD).setDepth(12);
        this.sun = this.add.image(0, 0, uiTex(this, 'icon_sun')).setDepth(13);
        this.moon = this.add.image(0, 0, uiTex(this, 'icon_moon')).setDepth(13);
        this.timeText = makeText(this, 0, 0, fmtTime(RUN_SECONDS), { size: 34, font: FONT_BODY }).setDepth(14);
        this.dawnLabel = makeText(this, 0, 0, 'UNTIL DAWN', { size: 14, color: UI.dim, bold: true, spacing: 3 }).setDepth(14);

        // --- weapon panel ---
        this.wIcon = this.add.image(0, 0, weaponIcon(this, 'shovel')).setDepth(12);
        this.wName = makeText(this, 0, 0, 'Shovel', { size: 30, font: FONT_TITLE, origin: [0, 0.5] }).setDepth(12);
        this.wAmmo = makeText(this, 0, 0, '∞', { size: 40, origin: [0, 0.5], color: UI.accent }).setDepth(12);
        this.slots = WEAPON_ORDER.map((w, i) => ({
            w,
            bg: null,
            icon: this.add.image(0, 0, weaponIcon(this, w)).setDepth(13),
            num: makeText(this, 0, 0, String(i + 1), { size: 14, color: UI.dim, origin: [1, 0] }).setDepth(14)
        }));
        this.wHint = makeText(this, 0, 0, 'TAP TO SWITCH', { size: 14, color: UI.dim, spacing: 2 }).setDepth(14).setVisible(isTouch);

        // --- banner & toast layers ---
        this.bannerBand = this.add.image(0, 0, radial).setTint(0x000000).setAlpha(0).setDepth(30);
        this.bannerText = makeText(this, 0, 0, '', { size: 110, font: FONT_TITLE, spacing: 18, strokeW: 8, shadow: { x: 0, y: 0, blur: 28, color: 'rgba(200,30,20,0.9)' } }).setDepth(31).setAlpha(0);
        this.toastPool = [];
        for (let i = 0; i < 6; i++) this.toastPool.push(makeText(this, 0, 0, '', { size: 30 }).setDepth(32).setVisible(false));

        // --- crosshair (desktop) ---
        if (!isTouch) {
            this.crosshair = this.add.image(-100, -100, uiTex(this, 'crosshair')).setDepth(100);
            this.input.on('pointerdown', () => { if (this.crosshair) { this.crosshair.setScale(this.chScale * 0.8); } });
            this.input.on('pointerup', () => { if (this.crosshair) this.crosshair.setScale(this.chScale); });
        }

        // --- touch: pause + weapon buttons + joysticks ---
        if (isTouch) {
            this.pauseBtn = this.add.image(0, 0, uiTex(this, 'btn_pause')).setDepth(40).setInteractive();
            this.pauseBtn.on('pointerdown', () => {
                if (this.ended) return;
                this.touch.pausePressed = true;
                sfx('sfx_ui_click');
                this.tweens.add({ targets: this.pauseBtn, scale: this.pauseBtn.scale * 0.85, duration: 70, yoyo: true });
            });
            this.weaponHit = this.add.rectangle(0, 0, 10, 10, 0, 0).setDepth(39).setInteractive();
            this.weaponHit.on('pointerdown', () => {
                if (this.ended) return;
                this.touch.weaponPressed = true;
                if (this.wPanel) {
                    setPanelVariant(this, this.wPanel, 'hud_hi');
                    this.time.delayedCall(140, () => this.wPanel && setPanelVariant(this, this.wPanel, 'hud'));
                }
                this.tweens.add({ targets: this.wIcon, scale: this.wIcon.scale * 1.2, duration: 80, yoyo: true });
            });
            const inRect = (r, x, y) => r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
            this.moveStick = new VirtualJoystick(this, {
                zone: (x) => !this.ended && x < this.scale.width * 0.45,
                rest: { x: 200, y: 700 }, radius: 90, follow: true, depth: 50
            });
            this.aimStick = new VirtualJoystick(this, {
                zone: (x, y) => !this.ended && x >= this.scale.width * 0.45 && !inRect(this.weaponRect, x, y) && !inRect(this.pauseRect, x, y),
                rest: { x: 1200, y: 700 }, radius: 90, depth: 50, tint: 0xffd8b0
            });
            this.sticks = [this.moveStick, this.aimStick];
        }
    }

    layout() {
        const W = this.scale.width, H = this.scale.height;
        const k = this.k = uiK(this);
        const ins = this.ins = safeInsets(this);
        const L = ins.left, T = ins.top, R = W - ins.right, B = H - ins.bottom;

        this.hurt.setDisplaySize(W, H);

        // ---- health (top-left) ---- (never overlaps the centred dawn widget)
        const dW = Math.round((isTouch ? 380 : 440) * k), dH = Math.round(118 * k);
        const hpW = Math.round(Math.min(400 * k, W / 2 - dW / 2 - L - 18 * k)), hpH = Math.round(64 * k);
        if (this.hpPanel) this.hpPanel.destroy();
        this.hpPanel = addPanel(this, L + hpW / 2, T + hpH / 2, hpW, hpH, 'hud').setDepth(10);
        this.heart.setPosition(L + 36 * k, T + hpH / 2).setScale(1.25 * k * (32 / this.heart.width));
        this.heartScale = this.heart.scale;
        this.bar = { x: L + 66 * k, y: T + hpH / 2 - 12 * k, w: hpW - 86 * k, h: 24 * k };
        this.hpText.setFontSize(Math.round(20 * k)).setPosition(this.bar.x + this.bar.w / 2, T + hpH / 2 + 1);

        // ---- kills + flashlight row ----
        const rowY = T + hpH + 12 * k + 26 * k;
        const kW = Math.round(170 * k), kH = Math.round(52 * k);
        if (this.killPanel) this.killPanel.destroy();
        this.killPanel = addPanel(this, L + kW / 2, rowY, kW, kH, 'hud').setDepth(10);
        this.skull.setPosition(L + 30 * k, rowY).setScale(1.1 * k * (32 / this.skull.width));
        this.killText.setFontSize(Math.round(30 * k)).setPosition(L + 56 * k, rowY + 1);
        const fx = L + kW + 12 * k + kH / 2;
        if (this.flashPanel) this.flashPanel.destroy();
        this.flashPanel = addPanel(this, fx, rowY, kH, kH, 'hud').setDepth(10).setVisible(this.hasFlashlight);
        this.flashIcon.setPosition(fx, rowY).setScale(kH * 0.78 / Math.max(this.flashIcon.width, this.flashIcon.height));
        this.flashGlow.setPosition(fx, rowY).setScale(kH * 1.6 / 256);

        // ---- dawn widget (top centre) ----
        this.dawn = { x: W / 2 - dW / 2, y: T, w: dW, h: dH, cx: W / 2 };
        if (this.dawnPanel) this.dawnPanel.destroy();
        this.dawnPanel = addPanel(this, W / 2, T + dH / 2, dW, dH, 'hud').setDepth(10);
        const iconS = k * 0.9;
        this.sun.setScale(iconS * 48 / this.sun.width); this.moon.setScale(iconS * 48 / this.moon.width);
        this.sunGlow.setScale(110 * k / 256);
        this.timeText.setFontSize(Math.round(32 * k));
        this.dawnLabel.setFontSize(Math.round(13 * k));
        this.lastDawnT = -1;
        this.drawDawn();

        // ---- weapon panel (bottom-right) ----
        const wW = Math.round(330 * k), wH = Math.round(150 * k);
        const wx = R - wW, wy = B - wH;
        this.weaponRect = { x: wx - 10 * k, y: wy - 10 * k, w: wW + 20 * k + ins.right, h: wH + 20 * k + ins.bottom };
        if (this.wPanel) this.wPanel.destroy();
        this.wPanel = addPanel(this, wx + wW / 2, wy + wH / 2, wW, wH, 'hud').setDepth(10);
        this.wLayout = { x: wx, y: wy, w: wW, h: wH };
        this.wIcon.setPosition(wx + 60 * k, wy + 44 * k);
        this.wName.setFontSize(Math.round(28 * k)).setPosition(wx + 120 * k, wy + 34 * k);
        this.ammoFs = Math.round(36 * k);
        this.wAmmo.setFontSize(this.ammoFs).setPosition(wx + 120 * k, wy + 72 * k);
        const sS = Math.round(50 * k), sGap = Math.round(10 * k);
        const sy = wy + wH - sS / 2 - 14 * k;
        this.slots.forEach((s, i) => {
            const sx = wx + 20 * k + sS / 2 + i * (sS + sGap);
            if (s.bg) s.bg.destroy();
            s.bg = addPanel(this, sx, sy, sS, sS, 'hud').setDepth(11);
            s.size = sS;
            s.icon.setPosition(sx, sy).setScale(sS * 0.8 / Math.max(s.icon.width, s.icon.height));
            s.num.setFontSize(Math.round(14 * k)).setPosition(sx + sS / 2 - 4 * k, sy - sS / 2 + 2 * k).setVisible(!isTouch);
        });
        this.wHint.setFontSize(Math.round(13 * k)).setPosition(wx + wW - 70 * k, sy + 2 * k);
        this.refreshWeapon(false);
        if (this.weaponHit) this.weaponHit.setPosition(wx + wW / 2, wy + wH / 2).setSize(wW + 20 * k, wH + 20 * k);
        if (this.weaponHit && this.weaponHit.input) this.weaponHit.input.hitArea.setTo(0, 0, wW + 20 * k, wH + 20 * k);

        // ---- pause button (touch) ----
        if (this.pauseBtn) {
            const ps = 76 * k;
            this.pauseBtn.setScale(ps / this.pauseBtn.width).setPosition(R - ps / 2, T + ps / 2);
            this.pauseRect = { x: R - ps - 20 * k, y: 0, w: ps + 20 * k + ins.right, h: T + ps + 20 * k };
        }

        // ---- banner / toasts ----
        this.bannerText.setPosition(W / 2, H * 0.36).setFontSize(Math.round(Math.min(110 * k, W / 9)));
        this.bannerBand.setPosition(W / 2, H * 0.36).setScale(W * 1.1 / 256, 260 * k / 256);
        for (const t of this.toastPool) t.setFontSize(Math.round(28 * k));
        this.toastBase = { x: W / 2, y: H * 0.62 };

        if (this.crosshair) { this.chScale = 1; this.crosshair.setScale(1); }

        // ---- joysticks ----
        if (this.sticks) {
            const r = Math.round(90 * Math.min(k, 1.6));
            for (const s of this.sticks) { s.radius = r; s.base.setScale(r * 2.3 / s.base.width); s.knob.setScale(r * 1.05 / s.knob.width); }
            const m = r * 1.15;
            this.moveStick.setRest(L + m + 20 * k, B - m - 20 * k, { left: L + m * 0.7, right: W * 0.45 - m * 0.5, top: T + m, bottom: B - m * 0.7 });
            this.aimStick.setRest(wx - m - 60 * k, B - m - 20 * k, { left: W * 0.45 + m * 0.5, right: R - m * 0.7, top: T + m, bottom: B - m * 0.7 });
        }
        if (this.hintText) this.hintText.setPosition(W / 2, isTouch ? H * 0.55 : B - 6 * k).setFontSize(Math.round(22 * k));

        this.drawHp(true);
    }

    // ------------------------------------------------------------------ state handlers
    onHp(hp, max) {
        const prev = this.hp;
        this.hp = Math.max(0, hp); if (max) this.maxHp = max;
        if (this.hp < prev) {
            this.ghostDelay = 0.45;
            this.flashT = 1;
            this.hurt.setAlpha(Math.min(0.75, 0.35 + (prev - this.hp) / this.maxHp * 2));
            this.tweens.add({ targets: this.heart, scale: this.heartScale * 1.35, duration: 80, yoyo: true });
        } else if (this.hp > prev) {
            this.shownHp = Math.min(this.shownHp, this.hp);
            this.ghostHp = this.hp;
            this.tweens.add({ targets: this.heart, scale: this.heartScale * 1.25, duration: 140, yoyo: true });
        }
        this.hpText.setText(`${Math.ceil(this.hp)} / ${this.maxHp}`);
    }

    onWeapon(d) {
        if (!d) return;
        if (d.owned) Object.assign(this.owned, d.owned);
        this.owned.shovel = true;
        const changed = d.weapon !== this.weapon;
        this.weapon = d.weapon || this.weapon;
        this.owned[this.weapon] = true;
        if (d.ammo !== undefined && this.weapon !== 'shovel') this.ammoBy[this.weapon] = d.ammo;
        this.refreshWeapon(changed);
    }

    onAmmo(d) {
        if (!d) return;
        if (d.ammoByWeapon) Object.assign(this.ammoBy, d.ammoByWeapon);
        if (d.weapon && d.ammo !== undefined && d.weapon !== 'shovel') this.ammoBy[d.weapon] = d.ammo;
        this.ammoBy.shovel = Infinity;
        const prev = this._lastAmmo;
        this.refreshWeapon(false);
        const now = this.ammoBy[this.weapon];
        if (prev !== undefined && now > prev) this.tweens.add({ targets: this.wAmmo, scale: 1.3, duration: 110, yoyo: true });
    }

    refreshWeapon(animate) {
        const w = this.weapon;
        const def = WEAPONS[w] || { name: w };
        const k = this.k || 1;
        this.wIcon.setTexture(weaponIcon(this, w));
        const iconSize = 70 * k;
        this.wIconScale = iconSize / Math.max(this.wIcon.width, this.wIcon.height);
        this.wIcon.setScale(this.wIconScale);
        this.wName.setText(def.name || w);
        const ammo = this.ammoBy[w];
        this._lastAmmo = ammo;
        if (w === 'shovel' || def.infinite || ammo === Infinity) {
            this.wAmmo.setText('∞').setColor(UI.dim).setFontSize(Math.round((this.ammoFs || 36) * 1.6));
        } else {
            const max = def.maxAmmo ? ` / ${def.maxAmmo}` : '';
            this.wAmmo.setText(`${ammo}${max}`).setFontSize(this.ammoFs || 36);
            this.wAmmo.setColor(ammo === 0 ? UI.danger : ammo <= (w === 'shotgun' ? 2 : 6) ? '#ffb060' : UI.accent);
        }
        for (const s of this.slots) {
            if (!s.bg) continue;
            const sel = s.w === w, own = !!this.owned[s.w];
            setPanelVariant(this, s.bg, sel ? 'hud_hi' : 'hud');
            s.icon.setAlpha(own ? (sel ? 1 : 0.75) : 0.22);
            if (own) s.icon.clearTint(); else s.icon.setTint(0x8a8070);
            s.num.setColor(sel ? UI.accent : UI.dim);
        }
        if (animate) {
            this.wIcon.setScale(this.wIconScale * 0.5).setAngle(-25);
            this.tweens.add({ targets: this.wIcon, scale: this.wIconScale, angle: 0, duration: 220, ease: 'Back.easeOut' });
            this.wName.setAlpha(0);
            this.tweens.add({ targets: this.wName, alpha: 1, duration: 200 });
        }
    }

    onKills(n) {
        this.kills = n;
        this.killText.setText(String(n));
        this.tweens.killTweensOf(this.skull);
        const s = (this.k || 1) * 1.1 * (32 / this.skull.width);
        this.skull.setScale(s * 1.3);
        this.tweens.add({ targets: this.skull, scale: s, duration: 160 });
    }

    onTime(t01, secondsLeft) {
        this.t01 = Phaser.Math.Clamp(t01, 0, 1);
        this.secondsLeft = secondsLeft ?? (1 - this.t01) * RUN_SECONDS;
        this.drawDawn();
    }

    onFlashlight(on) {
        if (this.hasFlashlight === on) return;
        this.hasFlashlight = on;
        this.flashPanel.setVisible(on); this.flashIcon.setVisible(on); this.flashGlow.setVisible(on);
        if (on) {
            const s = this.flashIcon.scale;
            this.flashIcon.setScale(s * 2.5);
            this.tweens.add({ targets: this.flashIcon, scale: s, duration: 450, ease: 'Back.easeOut' });
            this.flashGlow.setAlpha(0.9);
            this.tweens.add({ targets: this.flashGlow, alpha: 0.25, duration: 1200 });
        }
    }

    onGameEnd() {
        if (this.ended) return;
        this.ended = true;
        this.resetTouch();
        if (this.sticks) this.sticks.forEach((s) => s.setVisible(false));
        this.input.setDefaultCursor('default');
        if (this.crosshair) this.crosshair.setVisible(false);
        const all = this.children.list.filter((o) => o !== this.bannerText && o !== this.bannerBand);
        this.tweens.add({ targets: all, alpha: 0, duration: 700 });
    }

    // ------------------------------------------------------------------ drawing
    drawHp(force) {
        const b = this.bar; if (!b) return;
        const g = this.hpGfx;
        g.clear();
        const k = this.k || 1;
        const f = Phaser.Math.Clamp(this.shownHp / this.maxHp, 0, 1);
        const gf = Phaser.Math.Clamp(this.ghostHp / this.maxHp, 0, 1);
        const r = b.h / 2;
        g.fillStyle(0x050404, 0.9).fillRoundedRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4, r + 2);
        g.fillStyle(0x2a0c0a, 1).fillRoundedRect(b.x, b.y, b.w, b.h, r);
        if (gf > 0.005) g.fillStyle(0xffb090, 0.55).fillRoundedRect(b.x, b.y, Math.max(b.h, b.w * gf), b.h, r);
        if (f > 0.005) {
            const low = f < 0.3;
            const pulse = low ? 0.5 + 0.5 * Math.sin(this.time.now / 140) : 0;
            const flash = this.flashT;
            const top = lerpColor(low ? lerpColor(0xe04030, 0xff7050, pulse) : 0xe0483a, 0xffffff, flash * 0.8);
            const bot = lerpColor(0x8a1a14, 0xffd0d0, flash * 0.6);
            const fw = Math.max(b.h, b.w * f);
            g.fillGradientStyle(top, top, bot, bot, 1).fillRect(b.x + r * 0.5, b.y, fw - r, b.h);
            g.fillStyle(top, 1).fillCircle(b.x + r, b.y + r, r).fillStyle(lerpColor(top, bot, 0.5), 1).fillCircle(b.x + fw - r, b.y + r, r);
            g.fillGradientStyle(top, top, bot, bot, 1).fillRect(b.x + r, b.y, Math.max(0, fw - 2 * r), b.h);
            g.fillStyle(0xffffff, 0.22).fillRect(b.x + r, b.y + 3 * k, Math.max(0, fw - 2 * r), b.h * 0.22);
        }
        // tick marks every 25 %
        g.lineStyle(2, 0x000000, 0.45);
        for (let i = 1; i < 4; i++) g.lineBetween(b.x + b.w * i / 4, b.y + 3, b.x + b.w * i / 4, b.y + b.h - 3);
        g.lineStyle(2, UI.border, 0.9).strokeRoundedRect(b.x - 1, b.y - 1, b.w + 2, b.h + 2, r + 1);
        if (force) this.hpText.setText(`${Math.ceil(this.hp)} / ${this.maxHp}`);
    }

    drawDawn() {
        const d = this.dawn; if (!d) return;
        const t = this.t01;
        if (Math.abs(t - this.lastDawnT) < 0.0015 && this.lastSec === Math.ceil(this.secondsLeft)) return;
        this.lastDawnT = t; this.lastSec = Math.ceil(this.secondsLeft);
        const k = this.k || 1;
        const g = this.dawnGfx;
        g.clear();
        const ix = d.x + 10 * k, iy = d.y + 10 * k, iw = d.w - 20 * k;
        const horizonY = d.y + d.h * 0.62;
        const skyH = horizonY - iy;
        const top = skyAt(t, 1), bot = skyAt(t, 2);
        g.fillGradientStyle(top, top, bot, bot, 1).fillRect(ix, iy, iw, skyH);
        // ground
        g.fillStyle(0x07070a, 1).fillRect(ix, horizonY, iw, d.y + d.h - 10 * k - horizonY);
        // mountains silhouette on the horizon
        g.fillStyle(lerpColor(0x0b0d1a, 0x2a1a2a, t), 1);
        g.beginPath(); g.moveTo(ix, horizonY);
        const peaks = [0, 0.08, 0.16, 0.27, 0.35, 0.46, 0.55, 0.63, 0.74, 0.83, 0.92, 1];
        peaks.forEach((p, i) => g.lineTo(ix + iw * p, horizonY - (i % 2 ? 12 : 4) * k * (1 + (i % 3) * 0.4)));
        g.lineTo(ix + iw, horizonY); g.closePath(); g.fillPath();
        // arc path (dotted)
        const cx = d.cx, rx = iw * 0.4, ry = skyH - 14 * k;
        g.fillStyle(0xe8e0cc, 0.35);
        for (let a = 0; a <= 180; a += 9) {
            const rad = Phaser.Math.DegToRad(a);
            g.fillCircle(cx + Math.cos(rad) * rx, horizonY - Math.sin(rad) * ry, 1.5 * k);
        }
        // progress along the horizon
        g.fillStyle(0x000000, 0.6).fillRect(ix, horizonY - 1.5 * k, iw, 3 * k);
        g.fillStyle(UI.accentN, 1).fillRect(ix, horizonY - 1.5 * k, iw * t, 3 * k);

        // moon sinks: 160° → -10° (below right horizon) ; sun rises in the last 30 %
        const am = Phaser.Math.DegToRad(160 - t * 170);
        const mx = cx + Math.cos(am) * rx, my = horizonY - Math.sin(am) * ry;
        this.moon.setPosition(mx, my).setAlpha(Phaser.Math.Clamp((my < horizonY ? 1 : 1 - (my - horizonY) / (12 * k)), 0, 1));
        const ts = Phaser.Math.Clamp((t - 0.62) / 0.38, 0, 1);
        const as = Phaser.Math.DegToRad(190 - ts * 50);
        const sx = cx + Math.cos(as) * rx, sy = horizonY - Math.sin(as) * ry;
        this.sun.setPosition(sx, Math.min(sy, horizonY + 4 * k)).setAlpha(Phaser.Math.Clamp(ts * 3, 0, 1));
        this.sunGlow.setPosition(sx, horizonY - 4 * k).setAlpha(Phaser.Math.Clamp((t - 0.45) * 1.6, 0, 0.9));

        // time text
        const ty = horizonY + (d.y + d.h - 10 * k - horizonY) / 2;
        const done = t >= 1;
        this.timeText.setPosition(cx - 34 * k, ty + 1).setText(done ? 'DAWN' : fmtTime(Math.ceil(this.secondsLeft)));
        this.timeText.setOrigin(0.5);
        this.dawnLabel.setPosition(cx + 66 * k, ty + 1).setVisible(!done);
        if (done) this.timeText.setX(cx);
        const finale = this.secondsLeft <= 20 && !done;
        this.timeText.setColor(done ? '#ffd890' : finale ? UI.accent : UI.text);
    }

    // ------------------------------------------------------------------ banners & toasts
    showBanner(text) {
        if (!text) return;
        this.bannerQueue.push(String(text));
        if (!this.bannerBusy) this.nextBanner();
    }

    nextBanner() {
        const text = this.bannerQueue.shift();
        if (text === undefined) { this.bannerBusy = false; return; }
        this.bannerBusy = true;
        const warm = /dawn|sun|survive|morning/i.test(text);
        const bt = this.bannerText;
        bt.setText(text.toUpperCase());
        bt.setColor(warm ? '#ffe2a8' : '#efe4cc');
        bt.setShadow(0, 0, warm ? 'rgba(255,170,60,0.95)' : 'rgba(210,30,20,0.95)', 28, true, true);
        bt.setScale(1.35).setAlpha(0);
        const y0 = this.scale.height * 0.36;
        bt.y = y0;
        this.bannerBand.setAlpha(0);
        this.tweens.add({ targets: this.bannerBand, alpha: 0.55, duration: 300 });
        this.tweens.add({ targets: bt, scale: 1, alpha: 1, duration: 420, ease: 'Cubic.easeOut' });
        if (!warm) this.cameras.main.shake(260, 0.004);
        this.time.delayedCall(1900, () => {
            this.tweens.add({ targets: bt, alpha: 0, y: y0 - 30, scale: 0.96, duration: 600, ease: 'Quad.easeIn' });
            this.tweens.add({ targets: this.bannerBand, alpha: 0, duration: 600, onComplete: () => this.nextBanner() });
        });
    }

    showToast(text, color) {
        if (!text) return;
        let t = this.toastPool.find((o) => !o.visible);
        if (!t) { t = this.toasts.shift(); this.tweens.killTweensOf(t); }
        const k = this.k || 1;
        const lh = 38 * k;
        // push existing toasts up
        for (const o of this.toasts) { o._ty -= lh; this.tweens.add({ targets: o, y: o._ty, duration: 150 }); }
        const col = toHexNum(color ?? 0xe8e0cc);
        t.setText(String(text)).setColor(toCss(col)).setVisible(true).setAlpha(0).setScale(0.8);
        t.x = this.toastBase.x; t.y = this.toastBase.y + 20 * k; t._ty = this.toastBase.y;
        this.toasts.push(t);
        this.tweens.add({ targets: t, alpha: 1, scale: 1, y: t._ty, duration: 220, ease: 'Back.easeOut' });
        this.tweens.add({
            targets: t, alpha: 0, delay: 1700, duration: 500,
            onComplete: () => { t.setVisible(false); const i = this.toasts.indexOf(t); if (i >= 0) this.toasts.splice(i, 1); }
        });
    }

    showHint() {
        const k = uiK(this);
        const msg = isTouch
            ? 'Left thumb: move   ·   Right thumb: aim & fire   ·   Tap weapon to switch'
            : 'WASD move   ·   Mouse aim & fire\n1 2 3 / Q / wheel: switch weapon   ·   Esc: pause';
        this.hintText = makeText(this, this.scale.width / 2, this.scale.height - this.ins.bottom - 6 * k, msg, { size: Math.round(22 * k), color: UI.text }).setDepth(20).setAlpha(0).setLineSpacing(6);
        this.hintText.setOrigin(0.5, isTouch ? 0.5 : 1);
        if (isTouch) this.hintText.setY(this.scale.height * 0.55);
        this.tweens.add({ targets: this.hintText, alpha: 0.9, duration: 500, delay: 400 });
        this.tweens.add({ targets: this.hintText, alpha: 0, duration: 800, delay: 5500 });
    }

    // ------------------------------------------------------------------ touch
    resetTouch() {
        if (this.sticks) this.sticks.forEach((s) => s.reset());
        const tc = this.touch;
        if (tc) {
            tc.move.x = 0; tc.move.y = 0; tc.move.active = false;
            tc.aim.x = 0; tc.aim.y = 0; tc.aim.active = false; tc.aim.mag = 0;
        }
    }

    writeTouch() {
        const tc = this.touch; if (!tc || !this.sticks) return;
        const m = this.moveStick.state, a = this.aimStick.state;
        tc.move.x = m.x; tc.move.y = m.y; tc.move.active = m.active;
        tc.aim.x = a.x; tc.aim.y = a.y; tc.aim.active = a.active; tc.aim.mag = a.mag;
    }

    // ------------------------------------------------------------------ update
    update(time, delta) {
        const dt = delta / 1000;
        // health animation
        let dirty = false;
        if (this.shownHp !== this.hp) {
            const diff = this.hp - this.shownHp;
            this.shownHp += diff * Math.min(1, dt * 12);
            if (Math.abs(diff) < 0.2) this.shownHp = this.hp;
            dirty = true;
        }
        if (this.ghostDelay > 0) this.ghostDelay -= dt;
        else if (this.ghostHp > this.shownHp) { this.ghostHp = Math.max(this.shownHp, this.ghostHp - this.maxHp * 0.7 * dt); dirty = true; }
        else if (this.ghostHp < this.shownHp) this.ghostHp = this.shownHp;
        if (this.flashT > 0) { this.flashT = Math.max(0, this.flashT - dt * 5); dirty = true; }
        const low = this.hp > 0 && this.hp / this.maxHp < 0.3;
        if (low) dirty = true;
        if (dirty) this.drawHp(false);
        // damage vignette decay + low-hp pulse
        const target = low ? 0.18 + 0.14 * (0.5 + 0.5 * Math.sin(time / 260)) : 0;
        if (this.hurt.alpha > target) this.hurt.alpha = Math.max(target, this.hurt.alpha - dt * 1.4);
        else this.hurt.alpha = target;
        if (low) this.heart.setScale(this.heartScale * (1 + 0.12 * Math.max(0, Math.sin(time / 180))));
        else if (low !== this.lowHp) this.heart.setScale(this.heartScale);
        this.lowHp = low;

        if (this.crosshair && !this.ended) {
            const p = this.input.activePointer;
            this.crosshair.setPosition(p.x, p.y);
        }
        if (this.sticks) this.writeTouch();
    }

    // ------------------------------------------------------------------ demo (?scene=HUD&demo=1)
    buildDemoBackground() {
        const W = this.scale.width, H = this.scale.height;
        const g = this.add.graphics().setDepth(-10);
        g.fillStyle(0x1a2016, 1).fillRect(0, 0, W * 2, H * 2);
        g.lineStyle(1, 0x26301f, 1);
        for (let x = 0; x < W * 2; x += 48) g.lineBetween(x, 0, x, H * 2);
        for (let y = 0; y < H * 2; y += 48) g.lineBetween(0, y, W * 2, y);
        this.add.image(W / 2, H / 2, uiTex(this, 'light_radial')).setScale(3).setTint(0xffc080).setAlpha(0.25).setDepth(-9);
    }

    runDemo() {
        const ev = this.game.events;
        let t = 0, hp = 100, kills = 0, ammo = 0;
        const owned = { handgun: false, shotgun: false };
        const speed = Number(new URLSearchParams(location.search).get('speed') || 5);
        ev.emit(EVT.HP_CHANGED, hp, 100);
        ev.emit(EVT.WEAPON_CHANGED, { weapon: 'shovel', ammo: 0, owned });
        ev.emit(EVT.TIME, 0, RUN_SECONDS);
        this.time.addEvent({
            delay: 100, loop: true, callback: () => {
                if (this.ended) return;
                t = Math.min(RUN_SECONDS, t + 0.1 * speed);
                ev.emit(EVT.TIME, t / RUN_SECONDS, RUN_SECONDS - t);
                if (t >= RUN_SECONDS) ev.emit(EVT.BANNER, 'Dawn breaks');
            }
        });
        this.time.delayedCall(600, () => ev.emit(EVT.BANNER, 'They rise'));
        this.time.addEvent({ delay: 900, loop: true, callback: () => { kills += Phaser.Math.Between(0, 3); ev.emit(EVT.KILLS_CHANGED, kills); } });
        this.time.addEvent({
            delay: 1300, loop: true, callback: () => {
                if (Math.random() < 0.7) hp = Math.max(8, hp - Phaser.Math.Between(6, 18));
                else { hp = Math.min(100, hp + 30); ev.emit(EVT.TOAST, '+30 health', 0x7fc060); }
                ev.emit(EVT.HP_CHANGED, hp, 100);
            }
        });
        this.time.delayedCall(2500, () => {
            owned.handgun = true; ammo = 36;
            ev.emit(EVT.WEAPON_CHANGED, { weapon: 'handgun', ammo, owned: { ...owned } });
            ev.emit(EVT.TOAST, 'Handgun!', 0xf0a040);
            ev.emit(EVT.TOAST, '+36 handgun ammo', 0xe8e0cc);
        });
        this.time.addEvent({
            delay: 250, loop: true, callback: () => {
                if (this.weapon === 'handgun' && ammo > 0) { ammo--; ev.emit(EVT.AMMO_CHANGED, { weapon: 'handgun', ammo, ammoByWeapon: { handgun: ammo } }); }
            }
        });
        this.time.delayedCall(4000, () => { ev.emit(EVT.FLASHLIGHT, true); ev.emit(EVT.TOAST, 'Flashlight found', 0xfff0b0); });
        this.time.delayedCall(5500, () => {
            owned.shotgun = true;
            ev.emit(EVT.WEAPON_CHANGED, { weapon: 'shotgun', ammo: 8, owned: { ...owned } });
            ev.emit(EVT.TOAST, '+8 shotgun shells', 0xe8e0cc);
        });
        this.time.delayedCall(8000, () => ev.emit(EVT.WEAPON_CHANGED, { weapon: 'handgun', ammo, owned: { ...owned } }));
    }
}

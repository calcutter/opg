import Phaser from 'phaser';
import './style.css';
import { paintCover } from './cover.js';
import { makeWorld } from './world.js';
import { Combat } from './combat.js';
import { Lighting } from './lighting.js';
import { Controls } from './controls.js';
import { Audio } from './audio.js';

const get = id => document.getElementById(id);
const defaults = { music: 56, sfx: 76, fullscreen: false };
const clampVolume = (value, fallback) => Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : fallback;
function getSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('opg-settings'));
    return {
      music: clampVolume(saved?.music, defaults.music),
      sfx: clampVolume(saved?.sfx, defaults.sfx),
      fullscreen: saved?.fullscreen === true
    };
  } catch {
    return { ...defaults };
  }
}
const settings = getSettings();
function saveSettings() {
  try { localStorage.setItem('opg-settings', JSON.stringify(settings)); }
  catch { /* The session can still use the current settings. */ }
}

const nativeMobile = Boolean(window.Capacitor?.isNativePlatform?.());
const mobile = nativeMobile || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
  (navigator.maxTouchPoints > 1 && matchMedia('(pointer: coarse)').matches);
document.body.classList.toggle('touch', mobile);
if (mobile) get('front-controls').textContent = 'LEFT STICK TO MOVE  ·  RIGHT STICK TO AIM & ATTACK';
get('display-label').hidden = mobile;
paintCover(get('cover'));
const audio = new Audio(settings);
const frame = get('frame');
const front = get('front');
const hud = get('hud');
const dialog = get('dialog');
const controls = new Controls(frame, get('game'), mobile, togglePause);
const healthBar = get('health-bar');
const dawnBar = get('dawn-bar');
const vitalsMeter = healthBar.parentElement;
const healthValue = get('health-value');
const timeValue = get('time-value');
const killValue = get('kills');
const notice = get('notice');
const weaponButtons = Array.from(document.querySelectorAll('[data-weapon]'));
const startButton = get('start');
const settingsButton = get('settings');
const pauseButton = get('pause');
let screen = 'front';
let settingsFrom = 'front';
let playingScene = null;
let lastHudUpdate = -Infinity;

class MenuScene extends Phaser.Scene {
  constructor() { super('menu'); }
  create() { startButton.disabled = false; }
}

class VillageScene extends Phaser.Scene {
  constructor() { super('village'); }

  create() {
    playingScene = this;
    const seed = new Uint32Array(1);
    crypto.getRandomValues(seed);
    this.world = makeWorld(this, seed[0]);
    this.combat = new Combat(this, this.world, audio);
    const camera = this.cameras.main;
    camera.setBounds(0, 0, this.world.width, this.world.height);
    camera.centerOn(this.combat.player.x, this.combat.player.y);
    camera.startFollow(this.combat.player, true, .12, .12);
    this.lighting = new Lighting(this, this.world.torches);
    this.lighting.draw(this.combat, 0);
    lastHudUpdate = -Infinity;
    updateHud(this.combat);
  }

  update(time, delta) {
    if (screen !== 'playing') return;
    const input = controls.read(this.combat.player, this.cameras.main);
    this.combat.update(Math.min(delta, 100), input);
    this.lighting.draw(this.combat, time);
    if (this.combat.result || this.combat.elapsed - lastHudUpdate >= 45) updateHud(this.combat);
    if (this.combat.result) endRun(this.combat);
  }
}

startButton.disabled = true;
const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: 1440,
  height: 900,
  backgroundColor: '#17292b',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  render: { antialias: true, roundPixels: true },
  physics: { default: 'arcade', arcade: { gravity: { x:0, y:0 }, debug: false } },
  scene: [MenuScene, VillageScene],
  banner: false
});

function updateHud(combat) {
  lastHudUpdate = combat.elapsed;
  const left = Math.max(0, Math.ceil((combat.duration - combat.elapsed) / 1000));
  const mm = String(Math.floor(left / 60)).padStart(2, '0');
  const ss = String(left % 60).padStart(2, '0');
  const health = Math.max(0, Math.ceil(combat.health));
  const label = combat.elapsed < combat.noticeUntil ? combat.notice : '';
  healthBar.style.width = `${health}%`;
  vitalsMeter.setAttribute('aria-valuenow', health);
  dawnBar.style.width = `${Math.min(100, combat.elapsed / combat.duration * 100)}%`;
  healthValue.textContent = health;
  timeValue.textContent = `${mm}:${ss}`;
  killValue.textContent = combat.kills;
  if (notice.textContent !== label) notice.textContent = label;
  for (const button of weaponButtons) {
    const weapon = button.dataset.weapon;
    const active = weapon === combat.weapon;
    button.disabled = weapon !== 'shovel' && !combat.unlocked[weapon];
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', active);
    button.querySelector('strong').textContent = weapon === 'shovel' ? '∞' :
      (combat.unlocked[weapon] ? combat.ammo[weapon] : '–');
  }
}

function showDialog(title, detail, actions, options = false) {
  get('dialog-title').textContent = title;
  const subtitle = get('dialog-detail');
  subtitle.hidden = !detail;
  subtitle.textContent = detail;
  get('settings-content').hidden = !options;
  get('dialog-actions').replaceChildren(...actions.map(({ text, run, primary }, index) => {
    const button = document.createElement('button');
    button.textContent = text;
    if (primary ?? index === 0) button.className = 'primary';
    button.addEventListener('click', () => { audio.unlock(); audio.play('menu'); run(); });
    return button;
  }));
  dialog.hidden = false;
  front.inert = hud.inert = true;
  dialog.querySelector(options ? 'input' : '#dialog-actions button')?.focus({ preventScroll:true });
}

function startRun() {
  audio.unlock();
  audio.setIntensity(1);
  if (game.scene.isActive('village') || game.scene.isPaused('village')) game.scene.stop('village');
  controls.reset();
  controls.aimAngle = 0;
  controls.enabled = true;
  screen = 'playing';
  front.hidden = true;
  dialog.hidden = true;
  front.inert = hud.inert = false;
  hud.hidden = false;
  frame.classList.add('running');
  game.scene.start('village');
}

function returnToMenu() {
  game.scene.stop('village');
  playingScene = null;
  controls.enabled = false;
  controls.reset();
  screen = 'front';
  front.hidden = false;
  hud.hidden = true;
  dialog.hidden = true;
  front.inert = hud.inert = false;
  frame.classList.remove('running');
  audio.setIntensity(.8);
  startButton.focus({ preventScroll:true });
}

function endRun(combat) {
  controls.enabled = false;
  controls.reset();
  screen = 'result';
  game.scene.pause('village');
  const victory = combat.result === 'victory';
  const played = Math.floor(combat.elapsed / 1000);
  const survival = `${Math.floor(played / 60)}:${String(played % 60).padStart(2, '0')}`;
  audio.setIntensity(.65);
  showDialog(victory ? 'Sunrise.' : 'You fell.', victory ?
    `You held Alder Pass until daylight. ${combat.kills} slain.` :
    `You survived ${survival} in Alder Pass. ${combat.kills} slain.`,
  [{ text:'Play again', run:startRun }, { text:'Main menu', run:returnToMenu }]);
}

function showPause() {
  screen = 'pause';
  audio.setIntensity(.48);
  showDialog('Paused', '', [
    { text:'Resume', run:resume },
    { text:'Settings', run:openSettings },
    { text:'Main menu', run:returnToMenu }
  ]);
}

function resume() {
  if (!playingScene) return;
  dialog.hidden = true;
  front.inert = hud.inert = false;
  controls.reset();
  controls.enabled = true;
  screen = 'playing';
  audio.setIntensity(1);
  game.scene.resume('village');
}

function togglePause() {
  if (screen === 'settings') {
    closeSettings();
    return;
  }
  if (screen === 'pause') {
    resume();
    return;
  }
  if (screen !== 'playing' || !playingScene) return;
  controls.enabled = false;
  controls.reset();
  game.scene.pause('village');
  showPause();
}

function openSettings() {
  settingsFrom = screen;
  screen = 'settings';
  showDialog('Settings', '', [{ text:'Back', run:closeSettings }], true);
}

function closeSettings() {
  if (settingsFrom === 'pause') showPause();
  else {
    dialog.hidden = true;
    front.inert = hud.inert = false;
    screen = 'front';
    settingsButton.focus({ preventScroll:true });
  }
}

function onDisplayChange(fullscreen) {
  settings.fullscreen = fullscreen;
  get('display-mode').value = fullscreen ? 'full' : 'windowed';
  saveSettings();
}

async function setFullscreen(fullscreen) {
  try {
    if (window.opgDesktop) await window.opgDesktop.setFullscreen(fullscreen);
    else if (fullscreen) await document.documentElement.requestFullscreen();
    else if (document.fullscreenElement) await document.exitFullscreen();
    onDisplayChange(fullscreen);
  } catch {
    onDisplayChange(Boolean(document.fullscreenElement));
  }
}

for (const option of ['sfx', 'music']) {
  const slider = get(`${option}-volume`);
  const output = get(`${option}-value`);
  slider.value = settings[option];
  output.value = `${slider.value}%`;
  slider.addEventListener('input', () => {
    settings[option] = Number(slider.value);
    output.value = `${slider.value}%`;
    audio.sync();
    saveSettings();
  });
  slider.addEventListener('change', () => { if (option === 'sfx') audio.play('pickup'); });
}
get('display-mode').addEventListener('change', event => setFullscreen(event.target.value === 'full'));
document.addEventListener('fullscreenchange', () => onDisplayChange(Boolean(document.fullscreenElement)));
if (window.opgDesktop) {
  if (settings.fullscreen) setFullscreen(true);
  else window.opgDesktop.getFullscreen().then(onDisplayChange).catch(() => {});
}
startButton.addEventListener('click', startRun);
settingsButton.addEventListener('click', () => { audio.unlock(); audio.play('menu'); openSettings(); });
pauseButton.addEventListener('click', togglePause);
weaponButtons.forEach(button => button.addEventListener('click', () => {
  controls.switchWeapon = button.dataset.weapon;
  button.blur();
}));
document.addEventListener('visibilitychange', () => {
  if (document.hidden && screen === 'playing') togglePause();
});
const portrait = matchMedia('(orientation: portrait)');
portrait.addEventListener('change', () => {
  if (mobile && portrait.matches && screen === 'playing') togglePause();
});

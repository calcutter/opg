import './style.css'
import Phaser from 'phaser'
import { title } from './title'
import { audio } from './audio'
import { createWorld } from './world'
import { createCombat } from './combat'
import { night } from './night'
import { mobile, controls, choose, weapons, clearInput, readInput } from './controls'

const $ = (s) => document.querySelector(s)
const show = (s, v) => ($(s).hidden = !v)
const write = (s, v) => {
  const el = $(s)
  if (el.textContent !== String(v)) el.textContent = v
}
const format = (n) =>
  [Math.floor(n / 60), Math.floor(n % 60)].map((n) => String(n).padStart(2, '0')).join(':')
let state = 'menu',
  game,
  scene,
  elapsed = 0,
  combat,
  world,
  lights,
  noticeUntil,
  hitUntil
const duration = 300
function resize() {
  document.body.style.setProperty('--scale', Math.min(innerWidth / 1440, innerHeight / 900))
  if (mobile && innerHeight > innerWidth && state === 'game') pause()
}
resize()
window.addEventListener('resize', resize)
title()
for (const event of ['pointerdown', 'keydown']) window.addEventListener(event, audio.unlock, true)
for (const name of ['sfx', 'music']) {
  const el = $('#' + name)
  el.value = name === 'sfx' ? 80 : 65
  try {
    el.value = localStorage.getItem('opg-' + name) ?? el.value
  } catch {}
  el.oninput = () => {
    el.nextElementSibling.textContent = el.value + '%'
    audio.setVolumes($('#sfx').value / 100, $('#music').value / 100)
    try {
      localStorage.setItem('opg-' + name, el.value)
    } catch {}
  }
  el.oninput()
  el.onchange = () => audio.play('ui')
}
const full = () => document.fullscreenElement || document.webkitFullscreenElement
const screenLabel = () => write('#screen', full() ? 'Windowed' : 'Fullscreen')
show('#screen', !mobile && (document.fullscreenEnabled || document.webkitFullscreenEnabled))
document.addEventListener('fullscreenchange', screenLabel)
document.addEventListener('webkitfullscreenchange', screenLabel)
$('#screen').onclick = async () => {
  try {
    if (full()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document)
    else
      await (
        document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen
      ).call(document.documentElement)
  } catch {
    write('#screen', 'Unavailable')
  }
}
function display(next) {
  state = next
  clearInput()
  show('#menu', next === 'menu' || next === 'settings')
  $('#menu').inert = next !== 'menu'
  if (scene) scene.scene.setVisible(next !== 'menu' && next !== 'settings')
  show('#overlay', next !== 'menu' && next !== 'game' && next !== 'loading')
  show('#hud', next === 'game')
  document.activeElement?.blur()
  const settings = next === 'settings' || next === 'adjust'
  const end = next === 'victory' || next === 'death'
  show('#options', settings)
  show('#adjust', next === 'paused')
  show('#exit', !settings)
  show('#stats', end)
  if (end) write('#stats', format(elapsed) + ' survived   ·   ' + combat.kills + ' slain')
  write('h1', settings ? 'Settings' : next === 'victory' ? 'Dawn breaks' : end ? 'You fell' : 'Paused')
  write('#primary', settings ? 'Back' : end ? 'Try again' : 'Resume')
  audio.mode(end ? 'end' : settings ? (next === 'adjust' ? 'paused' : 'menu') : next)
  if (end) audio.play(next)
}
function pause() {
  if (state === 'game') display('paused')
}
function back() {
  if (state === 'settings') display('menu')
  else if (state === 'adjust') display('paused')
  else if (state === 'paused') display('game')
  else if (state === 'game') pause()
}
controls(() => state === 'game', back)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause()
})
window.addEventListener('blur', pause)
document.addEventListener('contextmenu', (e) => e.preventDefault())
document.addEventListener(
  'click',
  (e) => {
    if (e.target.closest('button:not(#start)')) audio.play('ui')
  },
  true,
)
$('#pause').onclick = pause
$('#settings').onclick = () => display('settings')
$('#adjust').onclick = () => display('adjust')
$('#exit').onclick = () => display('menu')
$('#primary').onclick = () => (['victory', 'death'].includes(state) ? start() : back())
$('#start').onclick = start
window.addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && !e.repeat && document.activeElement === document.body) {
    if (state === 'menu') start()
    else if (state === 'paused') back()
  }
})

function buildHud() {
  const icon = (k) =>
    scene.textures
      .get('opg-' + k)
      .getSourceImage()
      .toDataURL()
  $('#skull').src = icon('skull')
  $('#gear').replaceChildren()
  weapons.forEach((key, i) => {
    const el = document.createElement('button')
    el.ariaLabel = key
    el.innerHTML = '<b>' + (i + 1) + '</b><img alt="" src="' + icon(key) + '"><span></span>'
    el.onclick = () => choose(key)
    $('#gear').append(el)
  })
  write(
    '#help',
    mobile
      ? 'Left stick to move  ·  Drag right to attack  ·  Smash crates'
      : 'WASD to move  ·  Hold click to attack  ·  Smash crates for supplies',
  )
}
function hud() {
  const { player, kills, weapon, inventory } = combat
  write('#timer', format(Math.ceil(duration - elapsed)))
  write('#hp', player.hp)
  $('#bar div').style.width = player.hp + '%'
  write('#kills span', kills)
  if (elapsed >= noticeUntil) write('#notice', '')
  if (elapsed >= 7) write('#help', '')
  $('#flash').style.opacity = elapsed < hitUntil ? '.8' : '0'
  weapons.forEach((key, i) => {
    const el = $('#gear').children[i]
    el.classList.toggle('selected', key === weapon)
    el.disabled = i > 0 && !inventory[key]
    write('#gear button:nth-child(' + (i + 1) + ') span', i ? inventory[key] : '∞')
  })
}
function start() {
  state = 'loading'
  audio.play('start')
  if (game) scene.scene.restart()
  else
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1440,
      height: 900,
      parent: 'game',
      pixelArt: true,
      backgroundColor: '#091120',
      audio: { noAudio: true },
      input: { keyboard: false, mouse: false, touch: false },
      banner: false,
      scene: { create, update },
    })
}
function create() {
  scene = this
  elapsed = hitUntil = noticeUntil = 0
  world = createWorld(this)
  combat = createCombat(this, world, audio.play)
  lights = night(this, world)
  this.cameras.main.setBounds(0, 0, world.width, world.height).centerOn(combat.player.x, combat.player.y)
  this.events.off('notice')
  this.events.on('notice', (s) => {
    write('#notice', s)
    noticeUntil = elapsed + 1.8
  })
  buildHud()
  display('game')
  hud()
  if (import.meta.env.DEV)
    window.opg = {
      combat,
      world,
      scene,
      get elapsed() {
        return elapsed
      },
      set elapsed(t) {
        elapsed = t
      },
    }
}
function update(_, delta) {
  if (state !== 'game') return
  const dt = Math.min(0.075, delta / 1000)
  elapsed = Math.min(duration, elapsed + dt)
  const p = combat.player,
    cam = this.cameras.main,
    hp = p.hp
  combat.update(dt, elapsed, readInput(p, cam))
  if (hp > p.hp) hitUntil = elapsed + 0.18
  cam.centerOn(Math.round(p.x), Math.round(p.y))
  world.update(dt, elapsed, p)
  lights(elapsed, p)
  audio.intensity(elapsed / duration)
  hud()
  if (p.hp <= 0) display('death')
  else if (elapsed >= duration) display('victory')
}

export const mobile = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 1
export const weapons = ['shovel', 'handgun', 'shotgun']
const hud = document.querySelector('#hud')
const keys = new Set()
const sticks = ['left', 'right'].map((id, i) => ({
  el: document.getElementById(id),
  home: i ? 1240 : 200,
}))
let mouse = null,
  trigger = null,
  choice = null
function place(stick, x = stick.home, y = 694) {
  Object.assign(stick, { x, y, dx: 0, dy: 0, id: null })
  stick.el.style.left = x + 'px'
  stick.el.style.top = y + 'px'
  stick.el.firstChild.style.transform = ''
}
export function clearInput() {
  keys.clear()
  mouse = trigger = choice = null
  sticks.forEach((s) => place(s))
}
export function choose(name) {
  choice = name
}
export function controls(active, pause) {
  hud.classList.toggle('touch', mobile)
  const pos = (e) => {
    const rect = hud.getBoundingClientRect()
    return { x: ((e.clientX - rect.x) * 1440) / rect.width, y: ((e.clientY - rect.y) * 900) / rect.height }
  }
  hud.onpointerdown = (e) => {
    if (!active() || e.target.closest('button') || e.button !== 0) return
    const p = pos(e)
    hud.setPointerCapture(e.pointerId)
    if (e.pointerType === 'mouse') {
      mouse = p
      trigger = e.pointerId
    } else {
      hud.classList.add('touch')
      const stick = sticks[+(p.x > 720)]
      if (stick.id !== null) return
      place(stick, p.x, p.y)
      stick.id = e.pointerId
    }
  }
  hud.onpointermove = (e) => {
    if (!active()) return
    const p = pos(e)
    if (e.pointerType === 'mouse') {
      mouse = p
      return
    }
    const s = sticks.find((s) => s.id === e.pointerId)
    if (!s) return
    const dx = p.x - s.x,
      dy = p.y - s.y,
      length = Math.hypot(dx, dy)
    const d = Math.max(61, length)
    s.dx = dx / d
    s.dy = dy / d
    s.el.firstChild.style.transform = 'translate(' + 61 * s.dx + 'px,' + 61 * s.dy + 'px)'
  }
  hud.onpointerup =
    hud.onpointercancel =
    hud.onlostpointercapture =
      (e) => {
        if (trigger === e.pointerId) trigger = null
        const s = sticks.find((s) => s.id === e.pointerId)
        if (s) place(s)
      }
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && !e.repeat) pause()
    if (!active()) return
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
    keys.add(e.code)
    if (/^Digit[123]$/.test(e.code)) choice = weapons[+e.code[5] - 1]
  })
  window.addEventListener('keyup', (e) => keys.delete(e.code))
  clearInput()
}
export function readInput(p, cam) {
  const [left, right] = sticks
  let mx =
    left.dx + (keys.has('KeyD') || keys.has('ArrowRight')) - (keys.has('KeyA') || keys.has('ArrowLeft'))
  let my = left.dy + (keys.has('KeyS') || keys.has('ArrowDown')) - (keys.has('KeyW') || keys.has('ArrowUp'))
  const magnitude = Math.max(1, Math.hypot(mx, my))
  const aim = Math.hypot(right.dx, right.dy) > 0.18
  let angle = p.angle
  if (aim) angle = Math.atan2(right.dy, right.dx)
  else if (mouse) angle = Math.atan2(mouse.y + cam.scrollY - p.y, mouse.x + cam.scrollX - p.x)
  else if (mx || my) angle = Math.atan2(my, mx)
  const select = choice
  choice = null
  return {
    mx: mx / magnitude,
    my: my / magnitude,
    angle,
    fire: aim || trigger !== null || keys.has('Space'),
    select,
  }
}

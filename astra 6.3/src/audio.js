// Blue Vigil — original 6/8 score, 64 dotted quarters per minute.
// 16 bars = 30 seconds. Each pass changes the melody or instrumentation.
const beat = 60 / 64 / 3
const harmony = [
  // Bass and three upper voices, in MIDI pitch numbers.
  [38, 53, 57, 64],
  [34, 53, 57, 62],
  [31, 50, 58, 65],
  [33, 52, 57, 62],
  [41, 53, 57, 62],
  [40, 55, 60, 62],
  [39, 55, 58, 62],
  [33, 52, 55, 58],
  [34, 53, 57, 62],
  [36, 52, 55, 62],
  [38, 53, 57, 64],
  [33, 52, 55, 60],
  [31, 50, 58, 65],
  [39, 55, 58, 62],
  [33, 52, 57, 62],
  [33, 52, 55, 61],
]
const pitch = { A: 69, B: 70, C: 72, c: 73, D: 74, E: 76, e: 75, F: 77, G: 79, H: 81 }
const melodies = [
  [
    'D..A.E',
    'F...D.',
    'B..A..',
    '...E..',
    'F..E.D',
    'G...E.',
    'e..D..',
    '......',
    'A..D.F',
    'G...E.',
    'F..E.D',
    'C.....',
    'B..D.G',
    'F.e.D.',
    'E..D..',
    '...c..',
  ],
  [
    '......',
    '...A..',
    'D....B',
    'A.....',
    '...D..',
    'E.....',
    '...e..',
    '...E..',
    'F.....',
    'E.D...',
    '...A..',
    'C.....',
    '..B...',
    'G.e...',
    'D.....',
    '......',
  ],
  [
    'H..F.E',
    'D..F..',
    'G..D.B',
    'A...E.',
    'F.E.D.',
    'G..E..',
    'G.e.D.',
    '...A..',
    'D..F.H',
    'G..E.C',
    'F..E.D',
    'E...C.',
    'B.D.G.',
    'e..D..',
    'E.....',
    'c..A..',
  ],
]
const verses = [0, 1, 0, 2, 1, 0, 2, 1, 2, 0]
const clamp = (x) => Math.max(0, Math.min(1, x))

// Render a small mono sample bank once. Pitch variation and envelopes run on
// the audio thread, so a sudden burst of impacts costs no synthesis on a frame.
function makeBank(ctx) {
  const bank = {}
  const rate = 24000
  let seed = 95871
  const noise = () => (seed = (Math.imul(seed, 1664525) + 1013904223) | 0) / 2147483648
  const wave = (x) => Math.sin(2 * Math.PI * x)
  const tri = (x) => 1 - 4 * Math.abs(x - Math.floor(x) - 0.5)
  const env = (t, decay, attack = 0.001) => (t < 0 ? 0 : Math.min(1, t / attack) * Math.exp(-t / decay))
  const drop = (t, floor, depth, speed) => wave(floor * t + depth * (1 - Math.exp(-speed * t)))
  function sample(name, duration, fn) {
    const length = Math.ceil(duration * rate)
    const b = (bank[name] = ctx
      ? ctx.createBuffer(1, length, rate)
      : new AudioBuffer({ numberOfChannels: 1, length, sampleRate: rate }))
    const data = b.getChannelData(0)
    let low = 0,
      mid = 0
    for (let i = 0; i < data.length; i++) {
      const t = i / rate,
        n = noise()
      low += 0.055 * (n - low)
      mid += 0.34 * (n - mid)
      const value = fn(t, low * 4, mid * 2, n - mid)
      data[i] = Math.tanh(value) * Math.min(1, (duration - t) * 80)
    }
  }

  sample('bow', 3.6, (t) => {
    const x = 146.832 * t + 0.007 * wave(4.15 * t)
    return 0.48 * tri(x) + 0.34 * tri(x * 1.009) + 0.24 * wave(x * 0.995) + 0.13 * wave(2.002 * x)
  })
  sample('bass', 3.3, (t) => 0.65 * wave(73.416 * t) + 0.38 * tri(147 * t) + 0.22 * tri(73.19 * t))
  sample('glass', 2.5, (t) => {
    const x = 587.33 * t
    return (
      env(t, 0.55, 0.007) * (0.8 * wave(x) + 0.31 * wave(x * 1.003)) +
      env(t, 0.12) * (0.34 * wave(x * 2.008) + 0.13 * wave(x * 4.16))
    )
  })
  sample('reed', 2.6, (t, l) => {
    const x = 587.33 * t + 0.012 * wave(4.9 * t)
    return env(t, 1.4, 0.09) * (0.74 * wave(x) + 0.26 * tri(x * 0.996) + 0.12 * wave(2 * x) + 0.045 * l)
  })
  sample('pluck', 1.2, (t) => env(t, 0.18, 0.004) * (0.72 * tri(293.66 * t) + 0.36 * wave(587.6 * t)))
  sample('drum', 0.75, (t, l) => env(t, 0.13, 0.004) * drop(t, 63, 2, 55) + env(t, 0.045) * 0.55 * l)
  sample('tick', 0.19, (t, l, m, h) => env(t, 0.027) * (0.56 * h + 0.28 * wave(1870 * t)))
  sample(
    'wind',
    4,
    (t, l, m) => (0.7 * l + 0.18 * m) * (0.68 + 0.18 * wave(0.72 * t) + 0.14 * wave(1.43 * t)),
  )

  sample('swing', 0.37, (t, l, m) => {
    const lift = Math.exp(-(((t - 0.108) / 0.064) ** 2))
    return (
      lift * (l + 0.5 * m + 0.23 * wave(420 * t - 635 * t * t)) +
      env(t - 0.1, 0.081) * (0.14 * wave(1372 * t) + 0.09 * wave(1963 * t))
    )
  })
  sample(
    'hit',
    0.32,
    (t, l, m, h) =>
      env(t, 0.05) * (1.6 * drop(t, 94, 4, 75) + 1.2 * l) +
      env(t - 0.027, 0.021) * (m + 0.7 * h) +
      env(t, 0.078) * (0.24 * wave(832 * t) + 0.17 * wave(1296 * t)),
  )
  sample(
    'pistol',
    0.48,
    (t, l, m, h) =>
      env(t, 0.037) * 2.2 * drop(t, 111, 3, 115) +
      env(t, 0.017) * (2 * m + 2 * h) +
      env(t, 0.082) * (0.82 * l + 0.36 * m) +
      env(t - 0.096, 0.018) * (0.31 * h + 0.33 * wave(2270 * t)),
  )
  sample(
    'shotgun',
    1,
    (t, l, m, h) =>
      env(t, 0.103) * (2 * drop(t, 61, 3, 63) + 2.6 * l) +
      env(t, 0.049) * (2.2 * m + 1.4 * h) +
      env(t - 0.032, 0.082) * (1.5 * l + m) +
      env(t - 0.145, 0.16) * 0.48 * l +
      (env(t - 0.45, 0.039) + env(t - 0.61, 0.03)) * (0.9 * m + 0.46 * h + 0.35 * wave(642 * t)),
  )
  sample(
    'hurt',
    0.43,
    (t, l, m) =>
      env(t, 0.113) * (1.1 * tri(86 * t + 2.5 * (1 - Math.exp(-40 * t))) + 0.51 * l) +
      env(t - 0.088, 0.087) * (0.78 * wave(65 * t) + 0.34 * m),
  )
  sample(
    'crate',
    0.57,
    (t, l, m, h) =>
      env(t, 0.069) * (1.42 * l + 0.98 * drop(t, 123, 2, 47)) +
      (env(t, 0.025) + env(t - 0.066, 0.019) + env(t - 0.143, 0.028) + 0.6 * env(t - 0.265, 0.023)) *
        (m + 0.58 * h + 0.43 * wave(492 * t) + 0.38 * wave(736 * t)),
  )
  sample(
    'rise',
    1.15,
    (t, l, m) =>
      env(t, 0.35, 0.18) * (0.75 * l + 0.43 * m + 0.44 * wave(63 * t + 62 * t * t)) +
      (env(t - 0.18, 0.056) + env(t - 0.34, 0.046) + env(t - 0.43, 0.038)) * (m + 0.33 * wave(346 * t)),
  )
  sample(
    'kill',
    0.56,
    (t, l, m) =>
      (env(t, 0.051) + 0.74 * env(t - 0.087, 0.04) + 0.46 * env(t - 0.19, 0.063)) *
        (0.54 * m + 0.75 * l + 0.5 * wave(426 * t) + 0.45 * wave(887 * t)) +
      env(t, 0.15) * drop(t, 74, 9, 34),
  )
  sample(
    'step',
    0.25,
    (t, l, m, h) =>
      env(t, 0.043, 0.007) * (l + 0.48 * m + 0.6 * wave(84 * t)) +
      env(t - 0.052, 0.031) * (0.6 * m + 0.25 * h),
  )
  return bank
}

// Effect gain, minimum retrigger interval, random detuning.
const effects = {
  swing: [0.44, 0.09, 0.12],
  hit: [0.4, 0.055, 0.17],
  pistol: [0.58, 0.055, 0.065],
  shotgun: [0.82, 0.2, 0.06],
  hurt: [0.57, 0.2, 0.06],
  crate: [0.55, 0.1, 0.14],
  rise: [0.24, 0.35, 0.25],
  kill: [0.35, 0.078, 0.2],
  step: [0.19, 0.12, 0.19],
}
const cues = {
  // Instrument, gain, pitch, offset in seconds
  ui: [
    ['pluck', 0.31, 74, 0],
    ['glass', 0.18, 81, 0.035],
  ],
  pickup: [
    ['glass', 0.38, 74, 0],
    ['glass', 0.29, 81, 0.071],
    ['glass', 0.27, 86, 0.142],
  ],
  start: [
    ['drum', 0.53, 38, 0],
    ['pluck', 0.45, 62, 0],
    ['glass', 0.4, 69, 0.12],
    ['glass', 0.3, 76, 0.24],
  ],
  victory: [
    ['glass', 0.4, 69, 0],
    ['glass', 0.4, 74, 0.14],
    ['glass', 0.38, 78, 0.28],
    ['glass', 0.34, 81, 0.42],
    ['reed', 0.37, 74, 0.42],
    ['reed', 0.25, 78, 0.42],
    ['glass', 0.36, 86, 0.77],
  ],
  death: [
    ['drum', 0.64, 33, 0],
    ['glass', 0.34, 74, 0.18],
    ['glass', 0.3, 69, 0.52],
    ['glass', 0.3, 63, 0.88],
    ['reed', 0.33, 62, 1.23],
    ['glass', 0.24, 62, 1.23],
  ],
}
const roots = { bow: 50, bass: 38, glass: 74, reed: 74, pluck: 62, drum: 38 }

let ctx, bank, musicBus, effectBus, dry, room, echo
let fxVolume = 0.8,
  musicVolume = 0.65,
  mode = 'menu',
  progress = 0
let next = 0,
  step = 0,
  timer
const last = {}

// Prepare the instruments while the title screen loads. Creating standalone
// AudioBuffers doesn't require speaker access or a user gesture.
if (typeof AudioBuffer === 'function')
  setTimeout(() => {
    if (!bank) {
      try {
        bank = makeBank()
      } catch {
        /* Older WebKit needs ctx.createBuffer. */
      }
    }
  }, 0)

function gainNode(dest, value) {
  const gain = ctx.createGain()
  gain.gain.value = value
  gain.connect(dest)
  return gain
}

function voice(dest, name, when, volume, speed, pan = 0, length, attack) {
  const src = ctx.createBufferSource()
  src.buffer = bank[name]
  src.playbackRate.value = speed
  if (pan && ctx.createStereoPanner) {
    const panner = ctx.createStereoPanner()
    panner.pan.value = pan
    panner.connect(dest)
    dest = panner
  }
  const amp = gainNode(dest, volume)
  let end
  if (length) {
    end = when + Math.min(length, src.buffer.duration / speed)
    amp.gain.setValueAtTime(0, when)
    amp.gain.linearRampToValueAtTime(volume, when + attack)
    amp.gain.linearRampToValueAtTime(volume * 0.86, end - 0.25)
    amp.gain.linearRampToValueAtTime(0, end)
  }
  src.connect(amp)
  src.start(when)
  if (length) src.stop(end)
}

function note(dest, name, when, volume, key, pan, length, attack) {
  voice(dest, name, when, volume, 2 ** ((key - (roots[name] ?? key)) / 12), pan, length, attack)
}

function score(i, at) {
  const bar = Math.floor(i / 6),
    six = i % 6,
    n = bar % 16,
    pass = Math.floor(bar / 16)
  const menu = mode === 'menu'
  const phrase = menu ? pass % 2 : verses[pass % verses.length]
  const tension = menu ? 0 : progress
  const resolving = !menu && pass === 9 && n >= 12
  const chord = resolving
    ? [
        [34, 53, 57, 62],
        [36, 52, 55, 64],
        [38, 54, 57, 62],
        [38, 54, 57, 64],
      ][n - 12]
    : harmony[n]
  if (!six) {
    note(dry, 'bass', at, 0.25, chord[0], 0, 2.25, 0.2)
    note(room, 'bow', at, 0.14, chord[1], -0.42, 2.27, 0.52)
    note(room, 'bow', at, 0.13, chord[2], 0.43, 2.2, 0.44)
    if (!(bar % 2)) note(dry, 'wind', at, 0.071, 0, bar % 4 ? 0.46 : -0.46, 4, 0.86)
  }
  const tune = resolving ? ['D..F..', 'E...G.', 'H.....', '......'][n - 12] : melodies[phrase][n]
  const key = pitch[tune[six]]
  if (key) {
    const solo = !menu && [1, 3, 6, 8].includes(pass)
    note(room, solo ? 'reed' : 'glass', at, 0.255, key, 0.15)
    if (solo && six === 0) note(room, 'glass', at, 0.14, key - 12, -0.23)
  }
  if (resolving) return
  if (six === 3 || (six === 5 && n % 2) || (tension > 0.24 && six === 1)) {
    const tone = chord[six === 3 ? 2 : six === 5 ? 1 : 3]
    note(room, 'pluck', at, 0.16, tone, -0.34)
  }
  if (!menu) {
    if (!six || (six === 3 && tension > 0.14) || (six === 5 && tension > 0.62 && n % 2))
      note(dry, 'drum', at, (!six ? 0.27 : 0.17) + 0.16 * tension, six ? 41 : 38)
    if (tension > 0.32 && (six % 3 === 2 || tension > 0.73))
      note(dry, 'tick', at, six % 3 === 2 ? 0.115 : 0.06, 0, 0.25)
    if (tension > 0.48 && (six === 0 || six === 2 || six === 4))
      note(dry, 'pluck', at, 0.21, chord[0] + 12, 0.11)
    if (tension > 0.81 && six % 2 === 1)
      note(room, 'pluck', at + beat * 0.5, 0.137, chord[(six + 1) / 2] + 12, 0.49)
  }
}

function schedule() {
  if (!ctx || ctx.state !== 'running' || !dry || document.hidden) return
  if (next < ctx.currentTime) next = ctx.currentTime + 0.025
  while (next < ctx.currentTime + 0.22) {
    score(step++, next)
    next += beat
  }
}

// A fresh pair of sends on scene changes keeps already-scheduled tails
// from leaking through when a run is immediately restarted.
function transport(reset) {
  if (dry) {
    dry.gain.setTargetAtTime(0, ctx.currentTime, 0.055)
    const prevDry = dry,
      prevEcho = echo
    setTimeout(() => {
      prevDry.disconnect()
      prevEcho.disconnect()
    }, 370)
    dry = room = echo = null
  }
  clearInterval(timer)
  if (reset) step = 0
  if (mode !== 'game' && mode !== 'menu') return
  dry = gainNode(musicBus, 1)
  room = gainNode(dry, 1)
  const delay = ctx.createDelay()
  delay.delayTime.value = beat * 1.5
  const filter = ctx.createBiquadFilter()
  filter.frequency.value = 2300
  room.connect(delay).connect(filter)
  echo = gainNode(dry, 0.33)
  filter.connect(echo)
  echo.connect(delay)
  next = ctx.currentTime + 0.035
  schedule()
  timer = setInterval(schedule, 85)
}

function resume() {
  if (ctx && ctx.state !== 'running' && !document.hidden)
    ctx
      .resume()
      .then(schedule)
      .catch(() => {}) // Retry on the next gesture.
}

function unlock() {
  const Context = window.AudioContext || window.webkitAudioContext
  if (!Context) return
  if (!ctx) {
    ctx = new Context()
    const limit = ctx.createDynamicsCompressor()
    limit.threshold.value = -8
    limit.knee.value = 9
    limit.ratio.value = 8
    limit.attack.value = 0.001
    // Leave headroom for simultaneous transients and compressor makeup gain.
    limit.connect(gainNode(ctx.destination, 0.72))
    musicBus = gainNode(limit, musicVolume)
    effectBus = gainNode(limit, fxVolume)
    bank ??= makeBank(ctx)
    transport(true)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) ctx.suspend().catch(() => {})
      else resume()
    })
    window.addEventListener('pageshow', resume)
  }
  resume()
}

export const audio = {
  unlock,
  setVolumes(sfx, music) {
    fxVolume = clamp(sfx)
    musicVolume = clamp(music)
    if (!ctx) return
    musicBus.gain.setTargetAtTime(musicVolume, ctx.currentTime, 0.02)
    effectBus.gain.setTargetAtTime(fxVolume, ctx.currentTime, 0.02)
  },
  mode(name) {
    if (name === mode) return
    const returning = mode === 'paused' && name === 'game'
    mode = name
    if (name === 'game' && !returning) progress = 0
    if (ctx) transport(!returning && name !== 'paused')
  },
  intensity(fraction) {
    progress = clamp(fraction)
  },
  play(name) {
    if (!ctx || !fxVolume || document.hidden) return
    const t = ctx.currentTime
    if (cues[name]) {
      for (const [instrument, volume, key, delay] of cues[name])
        note(effectBus, instrument, t + delay, volume, key)
    } else if (effects[name]) {
      const [volume, gap, spread] = effects[name]
      if (t - last[name] < gap) return
      last[name] = t
      voice(effectBus, name, t, volume, 1 + spread * (Math.random() * 2 - 1))
    }
  },
}

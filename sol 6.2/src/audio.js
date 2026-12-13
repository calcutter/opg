import scoreUrl from './assets/alder-pass.mp3?inline';

const sounds = {
  shovel:   { length: .22, noise: .54, base: 172, fall: .43, shape: 2.7, voice: .17 },
  handgun:  { length: .26, noise: .78, base: 142, fall: .37, shape: 5.8, voice: .38 },
  shotgun:  { length: .49, noise: .80, base: 91,  fall: .47, shape: 5.2, voice: .51 },
  hit:      { length: .13, noise: .42, base: 102, fall: .43, shape: 4.3, voice: .35 },
  hurt:     { length: .33, noise: .19, base: 75,  fall: .47, shape: 2.2, voice: .49 },
  break:    { length: .36, noise: .57, base: 188, fall: .51, shape: 3.1, voice: .28, stutter: true },
  emerge:   { length: .42, noise: .25, base: 65,  fall: .42, shape: 1.8, voice: .24, stutter: true },
  pickup:   { length: .29, notes: [440, 622, 830], voice: .31 },
  menu:     { length: .13, notes: [480], voice: .12 },
  victory:  { length: .92, notes: [293.66, 369.99, 440, 587.33], voice: .32 },
  defeat:   { length: .85, notes: [196, 146.83, 98], voice: .33 }
};

function render(context, definition) {
  const count = Math.ceil(context.sampleRate * definition.length);
  const buffer = context.createBuffer(1, count, context.sampleRate);
  const output = buffer.getChannelData(0);
  const { notes, voice, length } = definition;
  let phase = 0;
  let filtered = 0;
  for (let i = 0; i < count; i++) {
    const time = i / context.sampleRate;
    const progress = time / length;
    if (notes) {
      for (let note = 0; note < notes.length; note++) {
        const age = time - note * length / (notes.length + 1);
        if (age < 0) break;
        const angle = age * notes[note] * 2 * Math.PI;
        output[i] += voice * (Math.sin(angle) + .18 * Math.sin(angle * 2.01)) *
          Math.min(1, age * 120) * Math.exp(-age * 9) * Math.min(1, (1 - progress) * 8);
      }
      continue;
    }
    const white = Math.random() * 2 - 1;
    filtered += (white - filtered) * (.09 + .66 * (1 - progress));
    const frequency = definition.base * Math.pow(definition.fall, progress * 2);
    phase += frequency * Math.PI * 2 / context.sampleRate;
    const pulse = definition.stutter ? .62 + .38 * Math.cos(time * 225 * (1 - progress * .4)) : 1;
    const rise = Math.min(1, time * (definition.base < 200 ? 320 : 80));
    const envelope = rise * Math.pow(1 - progress, definition.shape) * pulse;
    output[i] = envelope * (filtered * definition.noise +
      voice * (Math.sin(phase) + .19 * Math.sin(phase * 2.03)));
  }
  return buffer;
}

export class Audio {
  constructor(settings) {
    this.settings = settings;
    this.context = null;
    this.buffers = new Map();
    this.active = new Set();
    this.musicMix = .8;
  }

  unlock() {
    if (this.context) {
      if (this.context.state !== 'running') this.context.resume().catch(() => {});
      return;
    }
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    this.context = new AudioContext();
    this.effects = this.context.createGain();
    this.music = this.context.createGain();
    this.effects.connect(this.context.destination);
    this.music.connect(this.context.destination);
    this.sync();
    this.context.resume().catch(() => {});
    const encoded = scoreUrl.slice(scoreUrl.indexOf(',') + 1);
    const decoded = atob(encoded);
    const bytes = Uint8Array.from(decoded, character => character.charCodeAt(0));
    this.context.decodeAudioData(bytes.buffer).then(buffer => {
      const score = this.context.createBufferSource();
      score.buffer = buffer;
      score.loop = true;
      score.connect(this.music);
      score.start();
    }).catch(error => console.warn('Could not start the score', error));
  }

  setIntensity(value) {
    this.musicMix = value;
    this.sync();
  }

  sync() {
    if (!this.context) return;
    this.effects.gain.setTargetAtTime(this.settings.sfx / 100, this.context.currentTime, .04);
    this.music.gain.setTargetAtTime(this.settings.music / 100 * this.musicMix, this.context.currentTime, .18);
  }

  play(name) {
    if (!this.context || this.settings.sfx === 0 || !sounds[name] || this.active.size >= 24) return;
    if (!this.buffers.has(name)) this.buffers.set(name, render(this.context, sounds[name]));
    const source = this.context.createBufferSource();
    source.buffer = this.buffers.get(name);
    source.playbackRate.value = sounds[name].notes ? 1 : .90 + Math.random() * .20;
    source.connect(this.effects);
    source.onended = () => this.active.delete(source);
    this.active.add(source);
    source.start();
  }
}

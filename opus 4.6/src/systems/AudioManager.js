export class AudioManager {
  constructor(scene) {
    this.scene = scene;
    this.ctx = null;
    this.sfxVolume = 0.7;
    this.musicVolume = 0.4;
    this.musicGain = null;
    this.sfxGain = null;
    this.musicPlaying = false;
    this.buffers = {};
  }

  init() {
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.masterGain = this.ctx.createGain();
      this.masterGain.connect(this.ctx.destination);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVolume;
      this.sfxGain.connect(this.masterGain);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicVolume;
      this.musicGain.connect(this.masterGain);
      this.generateBuffers();
    } catch (e) {
      console.warn('Web Audio not available:', e);
    }
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  setSfxVolume(v) {
    this.sfxVolume = v;
    if (this.sfxGain) this.sfxGain.gain.value = v;
  }

  setMusicVolume(v) {
    this.musicVolume = v;
    if (this.musicGain) this.musicGain.gain.value = v;
  }

  generateBuffers() {
    const sr = this.ctx.sampleRate;

    this.buffers.gunshot = this.createBuffer(0.15, (i, len) => {
      const t = i / len;
      return (Math.random() * 2 - 1) * Math.exp(-t * 30) * 0.5;
    });

    this.buffers.shotgun = this.createBuffer(0.3, (i, len) => {
      const t = i / len;
      return (Math.random() * 2 - 1) * Math.exp(-t * 15) * 0.7;
    });

    this.buffers.shovel = this.createBuffer(0.2, (i, len, sr) => {
      const t = i / len;
      const freq = 200 + t * 400;
      return Math.sin(2 * Math.PI * freq * i / sr) * Math.exp(-t * 10) * 0.4;
    });

    this.buffers.enemyHit = this.createBuffer(0.12, (i, len, sr) => {
      const t = i / len;
      return (Math.random() * 2 - 1) * Math.exp(-t * 25) * 0.3
        + Math.sin(2 * Math.PI * 150 * i / sr) * Math.exp(-t * 20) * 0.2;
    });

    this.buffers.enemyDeath = this.createBuffer(0.4, (i, len, sr) => {
      const t = i / len;
      const freq = 300 - t * 250;
      return Math.sin(2 * Math.PI * freq * i / sr) * Math.exp(-t * 5) * 0.3
        + (Math.random() * 2 - 1) * Math.exp(-t * 8) * 0.2;
    });

    this.buffers.playerHit = this.createBuffer(0.2, (i, len, sr) => {
      const t = i / len;
      return Math.sin(2 * Math.PI * 200 * i / sr) * Math.exp(-t * 12) * 0.4
        + (Math.random() * 2 - 1) * Math.exp(-t * 20) * 0.2;
    });

    this.buffers.pickup = this.createBuffer(0.25, (i, len, sr) => {
      const t = i / len;
      const freq = 400 + t * 600;
      return Math.sin(2 * Math.PI * freq * i / sr) * Math.exp(-t * 6) * 0.3;
    });

    this.buffers.crateBreak = this.createBuffer(0.3, (i, len) => {
      const t = i / len;
      return (Math.random() * 2 - 1) * Math.exp(-t * 10) * 0.5;
    });

    this.buffers.spawn = this.createBuffer(0.5, (i, len, sr) => {
      const t = i / len;
      const freq = 60 + t * 40;
      return Math.sin(2 * Math.PI * freq * i / sr) * (1 - t) * 0.2
        + (Math.random() * 2 - 1) * 0.05;
    });

    this.buffers.empty = this.createBuffer(0.1, (i, len, sr) => {
      const t = i / len;
      return Math.sin(2 * Math.PI * 800 * i / sr) * Math.exp(-t * 20) * 0.2;
    });
  }

  createBuffer(duration, genFn) {
    if (!this.ctx) return null;
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * duration);
    const buffer = this.ctx.createBuffer(1, len, sr);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = genFn(i, len, sr);
    }
    return buffer;
  }

  play(name) {
    if (!this.ctx || !this.buffers[name]) return;
    this.resume();
    const source = this.ctx.createBufferSource();
    source.buffer = this.buffers[name];
    source.connect(this.sfxGain);
    source.start();
  }

  startMusic() {
    if (!this.ctx || this.musicPlaying) return;
    this.musicPlaying = true;
    this.playMusicLoop();
  }

  stopMusic() {
    this.musicPlaying = false;
    if (this.musicOsc) {
      try { this.musicOsc.stop(); } catch(e) {}
      this.musicOsc = null;
    }
    if (this.musicOsc2) {
      try { this.musicOsc2.stop(); } catch(e) {}
      this.musicOsc2 = null;
    }
  }

  playMusicLoop() {
    if (!this.musicPlaying || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [65.41, 73.42, 82.41, 87.31, 98, 82.41, 73.42, 65.41];
    const beatDur = 0.8;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    const oscGain = this.ctx.createGain();
    oscGain.gain.value = 0.08;
    osc.connect(oscGain);
    oscGain.connect(this.musicGain);

    const osc2 = this.ctx.createOscillator();
    osc2.type = 'triangle';
    const osc2Gain = this.ctx.createGain();
    osc2Gain.gain.value = 0.05;
    osc2.connect(osc2Gain);
    osc2Gain.connect(this.musicGain);

    for (let i = 0; i < notes.length; i++) {
      const t = now + i * beatDur;
      osc.frequency.setValueAtTime(notes[i], t);
      osc2.frequency.setValueAtTime(notes[i] * 1.5, t);
      oscGain.gain.setValueAtTime(0.08, t);
      oscGain.gain.exponentialRampToValueAtTime(0.02, t + beatDur * 0.8);
    }

    osc.start(now);
    osc.stop(now + notes.length * beatDur);
    osc2.start(now);
    osc2.stop(now + notes.length * beatDur);

    this.musicOsc = osc;
    this.musicOsc2 = osc2;

    osc.onended = () => {
      if (this.musicPlaying) this.playMusicLoop();
    };

    // Ambient drone
    if (!this.drone) {
      this.drone = this.ctx.createOscillator();
      this.drone.type = 'sine';
      this.drone.frequency.value = 55;
      const droneGain = this.ctx.createGain();
      droneGain.gain.value = 0.04;
      this.drone.connect(droneGain);
      droneGain.connect(this.musicGain);
      this.drone.start();
      this.droneGain = droneGain;
    }
  }
}

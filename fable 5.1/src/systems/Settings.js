import Phaser from 'phaser';
import { STORAGE_KEY } from '../config.js';

// STUB - replaced by the UI agent. API is the contract.
class Settings extends Phaser.Events.EventEmitter {
  constructor() { super(); this.sfxVolume = 0.8; this.musicVolume = 0.6; this.fullscreen = false; }
  load() { try { Object.assign(this, JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')); } catch (e) { /* ignore */ } }
  save() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ sfxVolume: this.sfxVolume, musicVolume: this.musicVolume, fullscreen: this.fullscreen })); } catch (e) { /* ignore */ } }
  set(key, value) { this[key] = value; this.save(); this.emit('change', key, value); }
}
export const settings = new Settings();

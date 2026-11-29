#!/usr/bin/env node
// Offline synthesiser for every key in AUDIO_KEYS → public/assets/audio/<key>.wav
// Pure Node (no deps). Run: npm run gen:audio   [-- --only sfx_handgun,music_menu] [--no-music]
// SFX: 16-bit PCM 44.1 kHz mono. Music: 16-bit PCM 32 kHz mono seamless loops (size budget).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AUDIO_KEYS } from '../src/game/constants.js';
import * as D from './audio/dsp.mjs';
import { SFX } from './audio/sfx.mjs';
import { MUSIC } from './audio/music.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public/assets/audio');
fs.mkdirSync(OUT, { recursive: true });

const args = process.argv.slice(2);
const onlyArg = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
const skipMusic = args.includes('--no-music');

// Spectral sanity expectations: [band-expression description, fn(bands, centroid) → ok]
const EXPECT = {
    sfx_zombie_groan_1: ['energy < 1 kHz ≥ 75 %', (b) => b.low + b.mid >= 0.75],
    sfx_zombie_groan_2: ['energy < 1 kHz ≥ 75 %', (b) => b.low + b.mid >= 0.75],
    sfx_emerge: ['energy < 250 Hz ≥ 50 %', (b) => b.low >= 0.5],
    sfx_footstep: ['centroid < 1.2 kHz', (b, c) => c < 1200],
    sfx_skeleton_rattle: ['energy > 1 kHz ≥ 50 %', (b) => b.hi + b.air >= 0.5],
    sfx_pickup: ['energy > 1 kHz ≥ 70 %', (b) => b.hi + b.air >= 0.7],
    sfx_shotgun: ['energy < 1 kHz ≥ 50 %', (b) => b.low + b.mid >= 0.5],
    sfx_wave: ['energy < 1 kHz ≥ 60 %', (b) => b.low + b.mid >= 0.6],
    sfx_player_hurt: ['energy < 1 kHz ≥ 60 %', (b) => b.low + b.mid >= 0.6],
    sfx_ui_hover: ['peak ≤ 0.4 (subtle)', null],
    music_night: ['energy < 1 kHz ≥ 60 %', (b) => b.low + b.mid >= 0.6],
    music_menu: ['energy < 1 kHz ≥ 60 %', (b) => b.low + b.mid >= 0.6]
};

const fmtDb = (v) => (v > 0 ? (20 * Math.log10(v)).toFixed(1) : '-inf').padStart(6);
const rows = [];
let warnings = 0, totalBytes = 0;
const keys = [...AUDIO_KEYS.sfx, ...AUDIO_KEYS.music].filter((k) => !onlyArg || onlyArg.includes(k));
const t0 = Date.now();

for (const key of keys) {
    const isMusic = key.startsWith('music_');
    if (isMusic && skipMusic) continue;
    const gen = isMusic ? MUSIC[key] : SFX[key];
    if (!gen) { console.log(`WARN no generator for ${key}`); warnings++; continue; }
    const sr = isMusic ? 32000 : 44100;
    D.setSR(sr);
    D.seed(hash(key));
    let x = gen();
    if (!isMusic) {
        // post: DC removal, edge fades, clip guard
        D.dcBlock(x, 12);
        D.fade(x, 0.0015, 0.012);
    }
    const a = D.analyze(x, sr, isMusic);
    const file = path.join(OUT, `${key}.wav`);
    const bytes = D.writeWav(file, [x], sr);
    totalBytes += bytes;
    const flags = [];
    if (a.clips > 0) flags.push(`CLIP×${a.clips}`);
    if (a.peak > 0.98) flags.push('HOT');
    if (Math.abs(a.dc) > 0.004) flags.push(`DC ${a.dc.toFixed(4)}`);
    if (a.peak < 0.05) flags.push('SILENT?');
    // small speakers (phones) reproduce little below ~300 Hz: most perceived loudness should sit above that
    if (!isMusic && a.phone < 0.5) { flags.push(`PHONE? (A-wtd ≥300Hz ${pct(a.phone)})`); warnings++; }
    const ex = EXPECT[key];
    if (ex) {
        const ok = ex[1] ? ex[1](a.bands, a.centroid) : (key === 'sfx_ui_hover' ? a.peak <= 0.4 : true);
        flags.push(ok ? `ok(${ex[0]})` : `FAIL(${ex[0]})`);
        if (!ok) warnings++;
    }
    if (a.seam) {
        const ratio = a.seam.jump / a.seam.p99;
        flags.push(`seam ${a.seam.jump.toFixed(4)} (p99 step ${a.seam.p99.toFixed(4)})${ratio > 1 ? ' SEAM-CLICK?' : ' ok'}`);
        if (ratio > 1) warnings++;
    }
    if (flags.some((f) => /CLIP|HOT|DC|SILENT/.test(f))) warnings++;
    const b = a.bands;
    rows.push(`${key.padEnd(22)} ${a.dur.toFixed(2).padStart(6)}s ${String(sr / 1000).padStart(4)}k pk${fmtDb(a.peak)} rms${fmtDb(a.rms)}  `
        + `<250:${pct(b.low)} 250-1k:${pct(b.mid)} 1-4k:${pct(b.hi)} >4k:${pct(b.air)} cen ${Math.round(a.centroid).toString().padStart(5)}Hz spk${pct(a.phone)} `
        + `${(bytes / 1024).toFixed(0).padStart(5)}KB  ${flags.join(' ')}`);
    console.log(rows[rows.length - 1]);
}

console.log('-'.repeat(100));
// total of all files on disk (not just regenerated ones)
let diskTotal = 0;
for (const f of fs.readdirSync(OUT)) if (f.endsWith('.wav')) diskTotal += fs.statSync(path.join(OUT, f)).size;
console.log(`generated ${rows.length} files (${(totalBytes / 1048576).toFixed(2)} MB) in ${((Date.now() - t0) / 1000).toFixed(1)} s; `
    + `audio dir total ${(diskTotal / 1048576).toFixed(2)} MB; warnings: ${warnings}`);
if (diskTotal > 14 * 1048576) console.log('WARN total audio size exceeds 14 MB budget');

function pct(v) { return (Math.round(v * 100) + '%').padStart(4); }
function hash(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

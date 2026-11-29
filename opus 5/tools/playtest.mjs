#!/usr/bin/env node
/**
 * Automated playtest: boots OPG headlessly, starts a run, drives synthetic
 * keyboard/mouse input for a while, and reports a timeline of live game state.
 *
 *   node tools/playtest.mjs [--secs 60] [--seed N] [--q t=290] [--shot out.png]
 *
 * Prints kills, health, weapon/ammo, enemies alive, crates broken and fps over time,
 * then the final scene and run stats. Exits non-zero if the page threw.
 */
import { createServer } from 'vite';
import puppeteer from 'puppeteer';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const all = (n) => args.reduce((a, v, i) => (v === '--' + n ? [...a, args[i + 1]] : a), []);
const SECS = parseInt(opt('secs', '60'), 10);

const server = await createServer({
  configFile: path.join(ROOT, 'vite.config.ts'), root: ROOT, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, strictPort: false },
});
await server.listen();
const q = [];
if (opt('seed', null)) q.push('seed=' + opt('seed'));
for (const e of all('q')) q.push(e);
const url = `http://127.0.0.1:${server.httpServer.address().port}/${q.length ? '?' + q.join('&') : ''}`;

const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--use-gl=angle', '--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist',
         '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--no-sandbox'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });

const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });
await new Promise((r) => setTimeout(r, 5000));

// Enter the run.
await page.mouse.click(720, 504);
await new Promise((r) => setTimeout(r, 2500));

const probe = () => page.evaluate(() => {
  const g = window.OPG_GAME;
  const gs = g?.scene?.getScene('GameScene');
  const active = g?.scene?.getScenes(true)?.map((s) => s.scene.key) ?? [];
  if (!gs || !gs.scene.isActive()) return { active, inRun: false };
  const w = gs.weapons;
  return {
    active, inRun: true,
    t: Math.round(gs.day?.elapsed ?? 0),
    hp: Math.round(gs.player?.hp ?? -1),
    kills: gs.stats?.kills ?? 0,
    score: gs.stats?.score ?? 0,
    shots: gs.stats?.shotsFired ?? 0,
    crates: gs.stats?.cratesBroken ?? 0,
    alive: gs.enemies?.aliveCount ?? 0,
    weapon: w?.currentId ?? '?',
    ammo: w?.current?.ammo ?? 0,
    owned: w ? Object.keys(w.slots).filter((k) => w.slots[k].owned).join('+') : '',
    flash: !!gs.player?.hasFlashlight,
    lights: gs.lighting?.lightCount ?? 0,
    fps: Math.round(g.loop.actualFps),
  };
});

const keys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
let held = null;
const rows = [];
const t0 = Date.now();
let lastSwap = 0;

while ((Date.now() - t0) / 1000 < SECS) {
  // Wander, sweep the mouse to aim, and attack constantly.
  if (held) await page.keyboard.up(held).catch(() => {});
  held = keys[(Math.random() * keys.length) | 0];
  await page.keyboard.down(held).catch(() => {});
  const ang = Math.random() * Math.PI * 2;
  await page.mouse.move(720 + Math.cos(ang) * 300, 450 + Math.sin(ang) * 260);
  await page.mouse.down();
  await new Promise((r) => setTimeout(r, 650));
  await page.mouse.up();
  if (Date.now() - lastSwap > 9000) { lastSwap = Date.now(); await page.keyboard.press('KeyQ'); }
  const s = await probe();
  rows.push(s);
  if (!s.inRun) break;
}
if (held) await page.keyboard.up(held).catch(() => {});

const shot = opt('shot', null);
if (shot) await page.screenshot({ path: path.isAbsolute(shot) ? shot : path.join(process.cwd(), shot) });

console.log('  t   hp kills score shots crates alive weapon/ammo      owned            fps');
for (let i = 0; i < rows.length; i += Math.max(1, Math.floor(rows.length / 14))) {
  const r = rows[i];
  if (!r.inRun) { console.log(`  -- left run, active scenes: ${r.active.join(',')}`); continue; }
  console.log(
    `${String(r.t).padStart(4)} ${String(r.hp).padStart(4)} ${String(r.kills).padStart(5)}` +
    ` ${String(r.score).padStart(5)} ${String(r.shots).padStart(5)} ${String(r.crates).padStart(6)}` +
    ` ${String(r.alive).padStart(5)}  ${(r.weapon + '/' + r.ammo).padEnd(15)} ` +
    `${(r.owned + (r.flash ? '+light' : '')).padEnd(16)} ${String(r.fps).padStart(3)}`,
  );
}
const last = rows[rows.length - 1];
console.log('\nfinal:', JSON.stringify(last));
const stats = await page.evaluate(() => window.OPG_GAME?.registry?.get('runStats') ?? null);
console.log('runStats:', JSON.stringify(stats));
console.log('page errors:', errors.length ? errors.slice(0, 8) : 'none');

await browser.close();
await server.close();
process.exit(errors.length ? 1 : 0);

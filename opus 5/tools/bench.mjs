#!/usr/bin/env node
/**
 * A/B performance bench: boots OPG, lets a horde build, then measures fps with
 * individual systems neutered one at a time so the real cost centre is obvious.
 */
import { createServer } from 'vite';
import puppeteer from 'puppeteer';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const WARM = parseInt(opt('warm', '40'), 10);

const server = await createServer({
  configFile: path.join(ROOT, 'vite.config.ts'), root: ROOT, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, strictPort: false },
});
await server.listen();
const url = `http://127.0.0.1:${server.httpServer.address().port}/?seed=424242`;

const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--use-gl=angle', '--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist',
         '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--no-sandbox'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });
await new Promise((r) => setTimeout(r, 4500));
await page.mouse.click(720, 504);
console.log(`warming up for ${WARM}s so the horde builds...`);
await new Promise((r) => setTimeout(r, WARM * 1000));

const measure = (label, setup, teardown) => page.evaluate(async (label, setup, teardown) => {
  const g = window.OPG_GAME;
  const gs = g.scene.getScene('GameScene');
  const saved = {};
  // eslint-disable-next-line no-new-func
  if (setup) new Function('gs', 'saved', setup)(gs, saved);
  await new Promise((r) => setTimeout(r, 700));
  // Count real animation frames rather than trusting an engine counter.
  const fps = await new Promise((resolve) => {
    let n = 0;
    const t0 = performance.now();
    const tick = () => {
      n++;
      if (performance.now() - t0 >= 3000) resolve(n / ((performance.now() - t0) / 1000));
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  if (teardown) new Function('gs', 'saved', teardown)(gs, saved);
  return { label, fps: Math.round(fps * 10) / 10, alive: gs.enemies.aliveCount };
}, label, setup, teardown);

const noop = (sys, fn = 'update') => [
  `saved.f = gs.${sys}.${fn}; gs.${sys}.${fn} = () => {};`,
  `gs.${sys}.${fn} = saved.f;`,
];

const cases = [
  ['baseline', null, null],
  ['no lighting', ...noop('lighting')],
  ['no particles', ...noop('fx')],
  ['no enemies ai', ...noop('enemies')],
  ['no fog', ...noop('fog')],
  ['no colour grade', ...noop('grade')],
  ['no world', ...noop('world')],
  ['no weapons', ...noop('weapons')],
  ['no projectiles', ...noop('projectiles')],
  ['no pickups', ...noop('pickups')],
];

for (const [label, setup, teardown] of cases) {
  const r = await measure(label, setup, teardown);
  console.log(`${r.label.padEnd(18)} ${String(r.fps).padStart(6)} fps   (${r.alive} enemies alive)`);
}

await browser.close();
await server.close();

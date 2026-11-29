// Headless screenshot / smoke-test tool (uses the system Google Chrome via playwright-core).
// Usage:
//   node tools/shot.mjs --url "http://localhost:8080/?scene=Game&seed=1" --out shots/a.png [--wait 3000]
//        [--w 1440 --h 900] [--touch] [--eval "js expression run after wait"] [--keys "KeyW:800,Space:100"]
//        [--mouse "x,y"] [--hold-mouse 1500] [--frames 3 --interval 1000]
// Prints console errors/warnings from the page. Exit code 1 if a page error occurred.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : def; };
const url = opt('url', 'http://localhost:8080/');
const out = opt('out', 'shots/shot.png');
const wait = Number(opt('wait', 3000));
const W = Number(opt('w', 1440)), H = Number(opt('h', 900));
const touch = !!opt('touch', false);
const frames = Number(opt('frames', 1));
const interval = Number(opt('interval', 1000));

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
const page = await ctx.newPage();
let hadError = false;
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(`[console.${m.type()}]`, m.text()); else if (opt('verbose')) console.log('[console]', m.text()); });
page.on('pageerror', (e) => { hadError = true; console.log('[pageerror]', e.message, e.stack?.split('\n').slice(0, 4).join(' | ')); });
await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(wait);
const mouse = opt('mouse');
if (mouse && mouse !== true) { const [x, y] = mouse.split(',').map(Number); await page.mouse.move(x, y); }
const hold = Number(opt('hold-mouse', 0));
if (hold) { await page.mouse.down(); await page.waitForTimeout(hold); await page.mouse.up(); }
const keys = opt('keys');
if (keys && keys !== true) {
    for (const part of keys.split(',')) {
        const [k, ms] = part.split(':');
        await page.keyboard.down(k); await page.waitForTimeout(Number(ms || 100)); await page.keyboard.up(k);
    }
}
const ev = opt('eval');
if (ev && ev !== true) { try { console.log('[eval]', JSON.stringify(await page.evaluate(ev))); } catch (e) { hadError = true; console.log('[eval error]', e.message); } }
fs.mkdirSync(path.dirname(out), { recursive: true });
for (let i = 0; i < frames; i++) {
    const file = frames > 1 ? out.replace(/\.png$/, `_${i}.png`) : out;
    await page.screenshot({ path: file });
    console.log('[shot]', file);
    if (i < frames - 1) await page.waitForTimeout(interval);
}
await browser.close();
process.exit(hadError ? 1 : 0);

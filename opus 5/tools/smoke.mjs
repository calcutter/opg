#!/usr/bin/env node
/**
 * Functional smoke test: drives OPG headlessly and asserts the whole game loop works —
 * menu, run start, combat, crates, loot, every weapon, the flashlight, damage, the HUD,
 * victory and defeat. Prints PASS/FAIL per check and exits non-zero on any failure.
 */
import { createServer } from 'vite';
import puppeteer from 'puppeteer';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const server = await createServer({
  configFile: path.join(ROOT, 'vite.config.ts'), root: ROOT, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0 },
});
await server.listen();
const PORT = server.httpServer.address().port;
const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--use-gl=angle', '--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist',
         '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--no-sandbox'],
});

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

async function session(query = '') {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(`http://127.0.0.1:${PORT}/${query}`, { waitUntil: 'networkidle2', timeout: 90000 });
  await new Promise((r) => setTimeout(r, 4500));
  return { page, errs };
}
const scenes = (page) => page.evaluate(() =>
  window.OPG_GAME.scene.getScenes(true).map((s) => s.scene.key));
const G = (page, fn) => page.evaluate(new Function('return ' + fn)());

// ---------- 1. menu, start, and the core loop ----------
{
  const { page, errs } = await session('?seed=99001');
  check('menu scene is active', (await scenes(page)).includes('MenuScene'));
  await page.mouse.click(720, 504);
  await new Promise((r) => setTimeout(r, 3000));
  const sc = await scenes(page);
  check('START enters the run', sc.includes('GameScene') && sc.includes('HudScene'), sc.join('+'));

  const world = await page.evaluate(() => {
    const gs = window.OPG_GAME.scene.getScene('GameScene');
    return {
      props: gs.map.props.length, crates: gs.map.crates.length, torches: gs.map.torches.length,
      buildings: gs.map.buildings.length, bridges: gs.map.bridges.length,
      spawnOpen: gs.world.isOpenAt(gs.map.playerSpawn.x, gs.map.playerSpawn.y),
      lights: gs.lighting.lightCount, darkness: +gs.day.darkness.toFixed(2),
    };
  });
  check('world generated', world.props > 500 && world.crates > 50 && world.buildings >= 6,
    `${world.props} props, ${world.buildings} buildings, ${world.crates} crates, ${world.bridges} bridges`);
  check('player spawns somewhere walkable', world.spawnOpen);
  check('torch lights registered', world.lights >= 30, `${world.lights} lights`);
  check('night starts dark', world.darkness > 0.85, `darkness ${world.darkness}`);

  // Enemies should arrive on their own.
  await new Promise((r) => setTimeout(r, 9000));
  check('enemies spawn unprompted', await G(page, '() => window.OPG_GAME.scene.getScene("GameScene").enemies.aliveCount > 0'));

  // Smash a crate by teleporting onto it and swinging.
  const crateRes = await page.evaluate(async () => {
    const gs = window.OPG_GAME.scene.getScene('GameScene');
    const c = gs.pickups.crates.getChildren().find((x) => x.active);
    if (!c) return { found: false };
    gs.player.setPosition(c.x - 26, c.y);
    const before = gs.stats.cratesBroken;
    for (let i = 0; i < 40; i++) {
      gs.pickups.damageCratesInArc(gs.player.x, gs.player.y, 80, 60, 0, Math.PI);
      await new Promise((r) => setTimeout(r, 60));
    }
    return { found: true, before, after: gs.stats.cratesBroken, pickups: gs.pickups.pickups.getChildren().filter((p) => p.active).length };
  });
  check('crates can be destroyed', crateRes.found && crateRes.after > crateRes.before,
    `broken ${crateRes.before} -> ${crateRes.after}`);

  // Loot routing and all three weapons.
  const loot = await page.evaluate(() => {
    const gs = window.OPG_GAME.scene.getScene('GameScene');
    gs.weapons.giveWeapon('handgun'); gs.weapons.giveWeapon('shotgun');
    gs.player.giveFlashlight();
    gs.player.hp = 40; gs.player.heal(35);
    return { owned: Object.keys(gs.weapons.slots).filter((k) => gs.weapons.slots[k].owned),
      hp: gs.player.hp, flash: gs.player.hasFlashlight };
  });
  loot.fired = {};
  for (const id of ['shovel', 'handgun', 'shotgun']) {
    const before = await page.evaluate((id) => {
      const gs = window.OPG_GAME.scene.getScene('GameScene');
      gs.weapons.select(id);
      return gs.stats.shotsFired;
    }, id);
    await page.mouse.move(1000, 450);
    await page.mouse.down();
    await new Promise((r) => setTimeout(r, 1600));
    await page.mouse.up();
    loot.fired[id] = await page.evaluate((before) => {
      const gs = window.OPG_GAME.scene.getScene('GameScene');
      return { shots: gs.stats.shotsFired - before, current: gs.weapons.currentId, ammo: gs.weapons.current.ammo };
    }, before);
  }
  check('weapons can be acquired', loot.owned.length === 3, loot.owned.join('+'));
  check('health pickups heal', loot.hp === 75, `hp ${loot.hp}`);
  check('flashlight is obtainable', loot.flash);
  check('shovel swings', loot.fired.shovel.shots > 0, JSON.stringify(loot.fired.shovel));
  check('handgun fires', loot.fired.handgun.shots > 0, JSON.stringify(loot.fired.handgun));
  check('shotgun fires', loot.fired.shotgun.shots > 0, JSON.stringify(loot.fired.shotgun));

  // Enemies must be killable, and must hurt the player.
  const combat = await page.evaluate(async () => {
    const gs = window.OPG_GAME.scene.getScene('GameScene');
    const k0 = gs.stats.kills;
    for (let i = 0; i < 90; i++) {
      gs.enemies.damageArea(gs.player.x, gs.player.y, 900, 400, 50);
      await new Promise((r) => setTimeout(r, 40));
    }
    const hp0 = gs.player.hp;
    gs.player.takeDamage(17, gs.player.x + 20, gs.player.y);
    return { kills: gs.stats.kills - k0, score: gs.stats.score, hp0, hp1: gs.player.hp };
  });
  check('enemies can be killed', combat.kills > 0, `${combat.kills} kills, score ${combat.score}`);
  check('player takes damage', combat.hp1 === combat.hp0 - 17, `${combat.hp0} -> ${combat.hp1}`);
  check('no runtime errors during play', errs.length === 0, errs.slice(0, 3).join(' | '));
  await page.close();
}

// ---------- 2. victory ----------
{
  const { page, errs } = await session('?seed=99002&t=297');
  await page.mouse.click(720, 504);
  await new Promise((r) => setTimeout(r, 25000));
  const sc = await scenes(page);
  const stats = await G(page, '() => window.OPG_GAME.registry.get("runStats")');
  check('surviving to dawn wins', sc.includes('ResultScene') && stats?.won === true,
    `scenes ${sc.join('+')}, stats ${JSON.stringify(stats)}`);
  check('no runtime errors on victory', errs.length === 0, errs.slice(0, 3).join(' | '));
  await page.close();
}

// ---------- 3. defeat ----------
{
  const { page, errs } = await session('?seed=99003');
  await page.mouse.click(720, 504);
  await new Promise((r) => setTimeout(r, 3000));
  await page.evaluate(() => {
    const gs = window.OPG_GAME.scene.getScene('GameScene');
    gs.player.takeDamage(999, gs.player.x + 10, gs.player.y);
  });
  await new Promise((r) => setTimeout(r, 20000));
  const sc = await scenes(page);
  const stats = await G(page, '() => window.OPG_GAME.registry.get("runStats")');
  const diag = await page.evaluate(() => {
    const gs = window.OPG_GAME.scene.getScene('GameScene');
    return { ended: gs?.ended, alive: gs?.player?.alive, pending: gs?.time?.getActiveEvents?.()?.length };
  });
  check('losing all health ends the run', sc.includes('ResultScene') && stats?.won === false,
    `scenes ${sc.join('+')} stats ${JSON.stringify(stats)} diag ${JSON.stringify(diag)}`);
  check('no runtime errors on defeat', errs.length === 0, errs.slice(0, 3).join(' | '));
  await page.close();
}

// ---------- 4. touch layout ----------
{
  const { page, errs } = await session('?touch=1&seed=99004');
  await page.setViewport({ width: 1600, height: 740 });
  await new Promise((r) => setTimeout(r, 1500));
  await page.mouse.click(800, 420);
  await new Promise((r) => setTimeout(r, 4000));
  const touch = await page.evaluate(() => {
    const gs = window.OPG_GAME.scene.getScene('GameScene');
    return { inRun: !!gs && gs.scene.isActive(), touchMode: gs?.controls?.touchMode };
  });
  check('touch mode uses virtual sticks', touch.touchMode === true, JSON.stringify(touch));
  check('no runtime errors in touch mode', errs.length === 0, errs.slice(0, 3).join(' | '));
  await page.close();
}

await browser.close();
await server.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);

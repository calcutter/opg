import { strict as assert } from 'node:assert'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
const errors = []
async function page(mobile = false) {
  const p = await browser.newPage(
    mobile
      ? { viewport: { width: 852, height: 393 }, isMobile: true, hasTouch: true }
      : { viewport: { width: 1440, height: 900 } },
  )
  p.on('pageerror', (e) => {
    errors.push(e)
    console.error(e)
  })
  p.setDefaultTimeout(10000)
  await p.goto(server.resolvedUrls.local[0])
  await p.waitForSelector('#start')
  return p
}
try {
  await server.listen()
  const p = await page()
  await p.click('#settings')
  await p.locator('#music').fill('20')
  await p.locator('#sfx').fill('30')
  await p.click('#primary')
  await p.reload()
  assert.equal(await p.inputValue('#music'), '20')
  assert.equal(await p.inputValue('#sfx'), '30')
  await p.click('#start')
  await p.waitForFunction(() => window.opg?.elapsed > 0)
  const seed = await p.evaluate(() => opg.world.seed)
  await p.mouse.move(902, 579)
  await p.mouse.down()
  await p.keyboard.down('d')
  await p.keyboard.down('s')
  await p.waitForFunction(() => opg.combat.inventory.handgun > 0)
  await p.mouse.up()
  await p.keyboard.up('d')
  await p.keyboard.up('s')
  await p.keyboard.press('1')
  await p.waitForFunction(() => opg.combat.weapon === 'shovel')
  await p.keyboard.press('2')
  await p.waitForFunction(() => opg.combat.weapon === 'handgun')
  await p.keyboard.press('Escape')
  const paused = await p.evaluate(() => opg.elapsed)
  await p.click('#adjust')
  await p.click('#primary')
  assert.equal(paused, await p.evaluate(() => opg.elapsed))
  await p.click('#primary')
  await p.evaluate(() => (opg.elapsed = 299.95))
  await p.getByText('Dawn breaks').waitFor()
  await p.click('#primary')
  await p.waitForFunction((seed) => opg.world.seed !== seed && opg.elapsed > 0, seed)
  assert.equal(await p.evaluate(() => opg.combat.inventory.handgun), 0)
  await p.evaluate(() => (opg.combat.player.hp = 0))
  await p.getByText('You fell').waitFor()
  await p.click('#exit')
  await p.click('#start')
  await p.waitForSelector('#hud')
  assert.equal(await p.evaluate(() => opg.combat.player.hp), 100)
  await p.close()
  console.log('Settings, combat, pause, sunrise, defeat, replay and return to menu passed.')
  const m = await page(true)
  await m.tap('#start')
  await m.waitForSelector('#left')
  const cdp = await m.context().newCDPSession(m)
  const dispatch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  const a = { id: 1, x: 180, y: 305 },
    b = { id: 2, x: 674, y: 300 }
  await dispatch('touchStart', [a])
  await dispatch('touchStart', [a, b])
  await dispatch('touchMove', [
    { ...a, x: 216, y: 330 },
    { ...b, x: 716, y: 330 },
  ])
  await m.waitForFunction(() => opg.combat.inventory.handgun > 0 && opg.combat.inventory.handgun < 42)
  await dispatch('touchEnd', [])
  await m.tap('#pause')
  await m.waitForSelector('#primary')
  await m.setViewportSize({ width: 393, height: 852 })
  await m.waitForSelector('#rotate')
  await m.close()
  assert.deepEqual(errors, [])
  console.log('Dual-touch movement, attack and portrait guard passed.')
} finally {
  await browser.close()
  await server.close()
}

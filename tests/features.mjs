import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
await mkdir('output', { recursive: true })
const base = process.env.BASE_URL || 'http://localhost:8787'
const chrome = await chromium.launch({ channel: 'chrome' })
try {
  const context = await chrome.newContext()
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (label) =>
    page.getByRole('button', { name: label, exact: true }).first().click({ timeout: 8000 })
  await page.goto(base)
  await page.waitForSelector('.status:not(.paused)')
  await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' })
  const check = async (name, w) => {
    await page.setViewportSize({ width: w, height: w > 900 ? 1040 : 850 })
    await page.screenshot({ path: 'output/' + name + '-' + w + '.png' })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), w)
    const issues = await page.evaluate(async () =>
      (await axe.run()).violations.map((v) => [v.id, v.nodes[0]?.html.slice(0, 180)]),
    )
    if (issues.length) errors.push([name, w, issues])
  }
  await click('Scorecard')
  await page.locator('.player-button').first().click()
  await page.waitForSelector('dialog.player[open]')
  await check('player', 320)
  await page.keyboard.press('Escape')
  await check('score', 390)
  await page.locator('.player-button').last().click()
  await page.locator('.matchup .chips button').first().click()
  await page.waitForSelector('.history-links')
  await click('Back to live')
  await click('Insights')
  await page.waitForSelector('.timeline')
  for (const w of [1440, 810, 390, 320]) await check('insights', w)
  if (await page.getByRole('button', { name: 'Previous ball' }).isDisabled())
    await page.waitForTimeout(3000)
  await click('Previous ball')
  await click('First ball')
  await click('Play replay')
  await page.waitForTimeout(1450)
  await click('Pause replay')
  await click('Earlier match')
  await page.waitForTimeout(900)
  await check('replay', 390)
  await click('Back to live')
  await click('Live')
  const seq = await page.locator('.review-ball').first().getAttribute('aria-label')
  await click(seq)
  await page.waitForSelector('.history-links')
  await click('Wicket alerts')
  await page.waitForTimeout(600)
  await check('alerts', 390)
  await page.keyboard.press('Escape')
  await page.goto(base + '/?ball=' + seq.split(' ')[2])
  await page.waitForSelector('.history-links')
  await click('Back to live')
  await page.waitForSelector('.status:not(.paused)')
  await context.setOffline(true)
  await page.waitForSelector('.offline')
  await page.waitForTimeout(6100)
  await context.setOffline(false)
  await page.waitForSelector('.catchup')
  await click('Replay')
  await page.waitForSelector('.history-links')
  assert.deepEqual(errors, [])
  console.log(
    'PASS charts, replay controls, alerts dialog, shared replay, catch-up and accessibility',
  )
} finally {
  await chrome.close()
}

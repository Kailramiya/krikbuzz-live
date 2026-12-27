import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
await mkdir('output', { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const context = await browser.newContext()
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const base = process.env.BASE_URL || 'http://localhost:8787'
  if (!process.env.BASE_URL)
    await page.addInitScript(() => {
      window.calls = []
      window.speechSynthesis.speak = (u) => window.calls.push(u.text)
      window.SpeechRecognition = class {
        start() {
          this.onresult({ results: [[{ transcript: 'What is the current score?' }]] })
          this.onend()
        }
        abort() {}
      }
    })
  await page.goto(base)
  await page.waitForSelector('.status:not(.paused)')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  const shell = await page.evaluate(async () => {
    const names = (await caches.keys()).filter((k) => k.startsWith('krikbuzz-'))
    return (await (await caches.open(names.at(-1))).keys()).map((r) => new URL(r.url).pathname)
  })
  assert.ok(shell.includes('/') && shell.filter((p) => p.endsWith('.woff2')).length === 2)
  assert.ok(shell.every((p) => !p.startsWith('/api/') && p !== '/ws'))
  await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' })
  for (const width of [1440, 820, 768, 390, 360, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 950 : 844 })
    await page.screenshot({ path: 'output/' + width + '.png' })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    if ([1440, 360].includes(width)) {
      const issues = await page.evaluate(async () =>
        (await axe.run()).violations.map((v) => [v.id, v.nodes[0].html.slice(0, 135)]),
      )
      assert.deepEqual(issues, [])
    }
  }
  const click = (name) => page.getByRole('button', { name, exact: true }).click({ timeout: 7000 })
  if (!process.env.BASE_URL) {
    await click('Listen to live deliveries')
    await page.waitForFunction(() => window.calls.length >= 2)
    await click('Stop audio commentary')
    assert.ok(
      await page.evaluate(() =>
        window.calls.every((t) => t.length > 0 && !t.includes('undefined')),
      ),
    )
  }
  await click('Scorecard')
  await page.waitForSelector('.bars')
  await click('Leaderboard')
  await page.waitForSelector('.board')
  await click('All time')
  await page.waitForSelector('.board')
  await click('Match')
  await click('Ask')
  await click('Who is the top scorer?')
  await page.waitForSelector('.qa', { timeout: 12000 })
  console.log('Answer:', await page.locator('.qa').innerText())
  if (!process.env.BASE_URL) {
    await click('Voice question')
    assert.equal(
      await page.getByLabel('Match question', { exact: true }).inputValue(),
      'What is the current score?',
    )
    await click('Ask question')
    await page.locator('.qa').nth(1).waitFor()
    await click('Sign in')
    await page.keyboard.press('Escape')
    await page.waitForSelector('dialog[open]', { state: 'detached' })
    await click('Sign in')
    await click('New here? Create an account')
    await page.getByLabel('Your name').fill('Browser fan')
    await page.getByLabel('Email').fill(randomUUID() + '@example.com')
    await page.getByLabel('Password').fill(randomUUID())
    await click('Create account')
    await page.waitForSelector('.account')
    await click('Predict')
    await page.locator('.options button').first().click({ timeout: 25000 })
    await page.waitForSelector('.picked')
    await click('Leaderboard')
    await page.waitForSelector('.history-row')
    await click('Chat')
    await page.locator('.reactions button').first().click()
    await page.waitForFunction(
      () => Number(document.querySelector('.reactions strong')?.textContent) > 0,
    )
    await page.getByLabel('Chat message').fill('What a shot!')
    await click('Send message')
    await page.getByText('What a shot!', { exact: true }).last().waitFor()
    await page.getByLabel('Chat message').fill('you idiot')
    await click('Send message')
    await page.waitForSelector('.fans .error')
    await click('Sign out Browser fan')
  }
  await context.setOffline(true)
  await page.reload()
  await page.waitForSelector('.offline')
  assert.ok(
    await page.evaluate(async () => {
      await document.fonts.ready
      return document.fonts.check('16px Inter') && document.fonts.check('700 36px Barlow')
    }),
  )
  await click('Scorecard')
  await page.waitForSelector('.bars')
  await page.waitForTimeout(3200)
  await context.setOffline(false)
  await page.waitForSelector('.catchup')
  await page.waitForSelector('.status:not(.paused)')
  assert.deepEqual(errors, [])
  console.log(
    'PASS responsive layout, axe, navigation, questions, offline reload, reconnection',
    process.env.BASE_URL ? '' : 'and fan actions',
  )
} finally {
  await browser.close()
}

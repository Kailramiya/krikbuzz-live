import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
await mkdir('output', { recursive: true })
const base = 'http://localhost:8787'
const chrome = await chromium.launch({ channel: 'chrome' })
const failed = []
const check = (ok, name) => {
  console.log(ok ? 'PASS' : 'FAIL', name)
  if (!ok) failed.push(name)
}
const prefix = process.env.SCREENSHOT_PREFIX || 'after'
async function start(setup, uri = '/') {
  const page = await chrome.newPage({
    viewport: { width: 390, height: 800 },
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(4500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await setup?.(page)
  await page.goto(base + uri)
  const ready = await page.waitForSelector('.status:not(.paused)').then(
    () => true,
    () => false,
  )
  return { page, ready, errors }
}
const fan = { id: 'fixture', name: 'SuperLongTestFan'.repeat(2), role: 'fan' }
async function mockAccount(p) {
  await p.addInitScript(() => sessionStorage.setItem('kb-token', 'browser-fixture'))
  await p.route('**/api/auth/me', (r) => r.fulfill({ json: { user: fan } }))
  await p.route('**/predictions/me', (r) => r.fulfill({ json: { predictions: [] } }))
  await p.route('**/leaderboard**', (r) =>
    r.fulfill({ json: { leaderboard: [{ ...fan, total: 1234, correct: 1001, points: 12345 }] } }),
  )
}
try {
  const a = await start(mockAccount)
  const p = a.page
  await p.waitForSelector('.account')
  const btn = (name) => p.getByRole('button', { name, exact: true }).first()
  await btn('Leaderboard').click()
  await btn('All time').click()
  await p.waitForSelector('.board tr')
  for (const width of [320, 360, 390, 560, 561, 768, 801, 820, 980, 981, 1024, 1280]) {
    await p.setViewportSize({ width, height: 760 })
    const stats = await p.evaluate(() => {
      const cuts = [
        ...document.querySelectorAll(
          '.panel,.head-inner,td,th,.mobile-tabs,.compact .wrap,.score,.head-actions',
        ),
      ].filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2)
      return [
        document.documentElement.scrollWidth,
        ...new Set(
          cuts.map((n) => n.tagName + '.' + n.className + ':' + (n.scrollWidth - n.clientWidth)),
        ),
      ]
    })
    check(stats[0] === width && stats.length === 1, 'width ' + width + ' ' + JSON.stringify(stats))
    if ([320, 801, 981].includes(width))
      await p.screenshot({ path: 'output/' + prefix + '-' + width + '.png' })
  }
  await p.setViewportSize({ width: 390, height: 800 })
  await btn('Insights').click()
  await p.waitForSelector('.timeline')
  await btn('Last match').click()
  await p.waitForSelector('.history-links')
  await btn('Insights').click()
  await p.waitForTimeout(200)
  check(
    await p
      .locator('.view-context')
      .innerText()
      .then((t) => t.includes('Live')),
    'reselecting Insights returns to live',
  )
  await btn('Chat').click()
  await p.waitForTimeout(500)
  const box = await p.locator('.composer').boundingBox()
  check(box.y + box.height <= 737, 'chat composer above phone navigation')
  await p.route('**/reactions', (r) =>
    r.fulfill({ status: 401, json: { error: 'Sign in to react' } }),
  )
  await p.locator('.reactions button').first().click()
  await p.waitForTimeout(350)
  check((await p.locator('.account').count()) === 0, 'expired session clears the signed-in UI')
  check(!a.errors.length, 'no uncaught errors on fan actions ' + a.errors)
  await p.close()
  const cases = [
    [
      'disabled storage',
      async (p) =>
        p.addInitScript(() => {
          for (const key of ['localStorage', 'sessionStorage'])
            Object.defineProperty(window, key, {
              get() {
                throw new DOMException('Storage disabled', 'SecurityError')
              },
            })
        }),
    ],
    [
      'incomplete cached score',
      async (p) =>
        p.addInitScript(() => localStorage.setItem('kb-score-v1', '{"game":{},"balls":[]}')),
    ],
    [
      'account refresh outage',
      async (p) => {
        await mockAccount(p)
        await p.route('**/api/auth/me', (r) =>
          r.fulfill({ status: 503, json: { error: 'Temporary outage' } }),
        )
      },
    ],
  ]
  for (const [name, setup] of cases) {
    const { page, ready, errors } = await start(setup)
    await page.waitForTimeout(350)
    check(ready && errors.length === 0, name + ' ' + errors.join('; '))
    if (name === 'account refresh outage')
      check(
        await page.evaluate(() => !!sessionStorage.getItem('kb-token')),
        'network errors preserve login',
      )
    await page.close()
  }
  const retry = await start(async (p) => {
    await p.route('**/moments/1', (r) => r.abort(), { times: 1 })
  }, '/?ball=1')
  await retry.page.waitForSelector('.notice')
  const control = retry.page.getByRole('button', { name: 'Retry replay' })
  if (await control.count()) await control.click()
  check(
    await retry.page.waitForSelector('.history-links', { timeout: 1500 }).then(
      () => true,
      () => false,
    ),
    'retry a failed replay',
  )
  await retry.page.close()
  assert.deepEqual(failed, [])
} finally {
  await chrome.close()
}

// Full Web Push round trip, using an isolated local Chrome profile only.
import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { setTimeout as sleep } from 'node:timers/promises'
const live = process.argv.includes('--live')
const base = live ? 'https://krikbuzz-live-app.aman-matchday.workers.dev' : 'http://localhost:8787'
const context = await chromium.launchPersistentContext('output/push-profile', {
  channel: 'chrome',
  permissions: ['notifications'],
  ignoreDefaultArgs: ['--disable-background-networking'],
})
let page
try {
  page = await context.newPage()
  await page.addInitScript(() =>
    navigator.serviceWorker?.addEventListener('message', (e) => {
      if (e.data?.type === 'wicket-alert') window.wickets.push(e.data.seq)
    }),
  )
  await page.addInitScript(() => (window.wickets = []))
  await page.goto(base)
  await page.waitForSelector('.status:not(.paused)')
  const id = crypto.randomUUID()
  const login = await fetch(base + '/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Alert test',
      password: crypto.randomUUID(),
      email: id + '@example.com',
    }),
  })
  const { token } = await login.json()
  assert.ok(token)
  const admin = live
    ? null
    : await (
        await fetch(base + '/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            email: process.env.ADMIN_EMAIL,
            password: process.env.ADMIN_PASSWORD,
          }),
        })
      ).json()
  if (!live) assert.equal(admin.user.role, 'admin')
  const next = () =>
    fetch(base + '/api/matches/demo/simulate', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + admin.token },
    }).then((r) => r.json())
  const current = () => fetch(base + '/api/matches/demo').then((r) => r.json())
  const warm = await page.evaluate(async () => {
    const { publicKey } = await (await fetch('/api/matches/demo/alerts')).json()
    const reg = await navigator.serviceWorker.ready
    for (const n of await reg.getNotifications()) n.close()
    const sub =
      (await reg.pushManager.getSubscription()) ||
      (await reg.pushManager.subscribe({ applicationServerKey: publicKey, userVisibleOnly: true }))
    return new URL(sub.endpoint).hostname
  })
  console.log('Registered test browser with', warm)
  await page.evaluate((token) => {
    localStorage.removeItem('krikbuzz-alerts')
    sessionStorage.setItem('kb-token', token)
  }, token)
  await page.reload()
  await page.waitForSelector('.account')
  let verified = false
  for (let attempt = 0; attempt < 3; attempt++) {
    const match = await current()
    if (match.game.result) {
      if (live) {
        await sleep(3200)
        continue
      }
      await next()
    }
    await page.getByRole('button', { name: 'Wicket alerts' }).click()
    const enable = page.getByText('Notify me for this match', { exact: true })
    await enable.click({ timeout: 6000 })
    await page.getByText('Turn off alerts', { exact: true }).waitFor({ timeout: 12000 })
    await page.keyboard.press('Escape')
    if (live) {
      console.log('Watching the live feed for a wicket in match', match.cycle)
      await page.waitForFunction(
        (c) =>
          window.wickets.length || JSON.parse(localStorage.getItem('kb-score-v1')).game.cycle !== c,
        match.cycle,
        { timeout: 210000 },
      )
      await sleep(2000)
      const seq = await page.evaluate(() => window.wickets.at(-1))
      if (!seq) continue
      const replay = await (await fetch(base + '/api/matches/demo/moments/' + seq)).json()
      const delivery = replay.balls.find((b) => b.seq === seq)
      assert.equal(delivery.isWicket, true)
      assert.equal(delivery.cycle, match.cycle)
      console.log('PASS production Web Push for wicket', seq, 'verified against match archive')
      verified = true
      break
    }
    let b
    for (let j = 0; j < 90; j++) {
      b = await next()
      if (b.isWicket || b.cycle !== match.cycle) break
    }
    if (b.cycle !== match.cycle && !b.isWicket) continue
    if (!b.isWicket) continue
    console.log('Testing wicket delivery', b.seq)
    let result = false
    for (let j = 0; j < 25; j++) {
      await sleep(1000)
      result = await page.evaluate(async (seq) => {
        const items = await (await navigator.serviceWorker.ready).getNotifications()
        return (
          window.wickets.includes(seq) ||
          items.some((n) => n.data.seq === seq && n.title.includes('Wicket!'))
        )
      }, b.seq)
      if (result) break
    }
    assert.ok(result, 'Wicket notification did not reach the test browser')
    verified = true
    console.log('PASS wicket reached Chrome through push service and service worker')
    break
  }
  assert.ok(verified)
} finally {
  if (page)
    await page
      .evaluate(async () => {
        const r = await navigator.serviceWorker.ready
        for (const n of await r.getNotifications()) n.close()
        const sub = await r.pushManager.getSubscription()
        const token = sessionStorage.getItem('kb-token')
        if (token && sub)
          await fetch('/api/matches/demo/alerts', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + token },
            body: JSON.stringify({ action: 'disable', endpoint: sub.endpoint }),
          })
        if (token)
          await fetch('/api/auth/logout', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + token },
          })
        await sub?.unsubscribe()
      })
      .catch(() => {})
  await context.close()
}

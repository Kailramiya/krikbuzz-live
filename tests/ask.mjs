import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { mkdir } from 'node:fs/promises'
const url = process.env.BASE_URL || 'http://localhost:8787'
const deployed = new URL(url).hostname === 'krikbuzz-live-app.aman-matchday.workers.dev'
const browser = await chromium.launch({ channel: 'chrome' })
await mkdir('output', { recursive: true })
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  await page.waitForSelector('.status:not(.paused)')
  await page.getByRole('button', { name: 'Ask', exact: true }).click()
  const input = page.getByLabel('Match question', { exact: true })
  const ask = async (q) => {
    await input.fill(q)
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/ask') && r.request().method() === 'POST',
      { timeout: 15000 },
    )
    await page.getByRole('button', { name: 'Ask question' }).click()
    const a = await (await response).json()
    await page.locator('.qa p').getByText(a.answer, { exact: true }).last().waitFor()
    console.log(q, a.answer, 'at', a.asOf)
    return a
  }
  const seq = deployed ? 1165 : 1
  if (deployed) {
    const top = await ask('Who is the top scorer through ball #1216?')
    assert.equal(top.player, 'Rohit Sharma')
    assert.match(top.answer, /27 runs/)
  }
  const hello = await ask('hi')
  assert.equal(hello.kind, 'message')
  assert.equal(await page.locator('.qa').last().locator('.link').count(), 0)
  const sharma = await ask('okay tell me who took wicket of sharma')
  assert.match(sharma.answer, /Rohit Sharma/)
  if (deployed) {
    assert.match(sharma.answer, /42 not out/)
    assert.equal(sharma.replaySeq, 1235)
    assert.equal(sharma.cycle, 21)
    const bowler = await ask('who is best bowler through ball #1283')
    assert.match(bowler.answer, /Jasprit Bumrah .*2 wickets/)
  }
  const a = await ask('give stat of ball ' + seq)
  const b = await ask('what happened on ball ' + seq)
  assert.equal(a.answer, b.answer)
  assert.equal(b.replaySeq, seq)
  if (deployed)
    assert.match(
      b.answer,
      /Kuldeep Yadav to Travis Head — dot ball. Australia 35\/0 after 3.1 overs/,
    )
  await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' })
  await page.screenshot({ path: 'output/ask-mobile.png' })
  const issues = await page.evaluate(async () =>
    (await axe.run()).violations.map((v) => [v.id, v.nodes[0]?.html.slice(0, 180)]),
  )
  assert.deepEqual(issues, [])
  await page
    .locator('.qa')
    .last()
    .getByRole('button', { name: 'Match ' + b.cycle + ' · Replay ball #' + seq })
    .click()
  await page.waitForSelector('.history-links')
  await page.waitForSelector('.moment')
  if (deployed) assert.match(await page.locator('.moment').innerText(), /Yadav to Head/)
  assert.deepEqual(errors, [])
  console.log('PASS greetings, dismissal, recorded balls, mobile accessibility and replay')
} finally {
  await browser.close()
}

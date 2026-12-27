// Read-only checks. A ball can land during any network request, so compare
// each answer with the delivery sequence it cites, never with today's latest.
import assert from 'node:assert/strict'
const base = (process.env.BASE_URL || 'http://localhost:8787') + '/api/matches/demo'
async function check(question, verify) {
  const response = await fetch(base + '/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
  })
  assert.equal(response.status, 200)
  const { answer, asOf, cycle } = await response.json()
  const { balls } = await (await fetch(base + '/moments/' + asOf)).json()
  const at = balls.filter((b) => b.seq <= asOf)
  const b = at.at(-1)
  assert.equal(b.seq, asOf)
  assert.equal(b.cycle, cycle)
  verify(answer, b, at)
  console.log('PASS', asOf, question, answer)
}
await check('स्कोर क्या है?', (a, b) =>
  assert.equal(a, b.score.runs + '/' + b.score.wickets + ' in ' + b.score.overs + ' overs.'),
)
await check('Who took the last wicket?', (a, b, balls) => {
  const w = balls.findLast((ball) => ball.isWicket)
  if (!w) return assert.match(a, /No wickets/)
  assert.ok(a.includes(w.bowler + ' bowled ' + w.batter + ' for ' + w.batterRuns + ' '))
  assert.ok(a.endsWith(w.score.runs + '/' + w.score.wickets + '.'))
})
await check('How many runs in the last over?', (a, b, balls) => {
  const n = Math.floor(b.score.legalBalls / 6)
  if (!n) return assert.match(a, /recorded/)
  const total = balls
    .filter((d) => d.innings === b.innings && d.over === n)
    .reduce((t, d) => t + d.runs + d.extras, 0)
  assert.ok(a.startsWith('Over ' + n + ' of this innings — ' + total + ' run'))
})
await check('Who is the top scorer?', (a, b, balls) => {
  const scores = new Map()
  for (const d of balls) if (d.isLegal) scores.set(d.batter, (scores.get(d.batter) || 0) + d.runs)
  if (!scores.size) return assert.match(a, /recorded/)
  const high = Math.max(...scores.values())
  for (const [name, runs] of scores) if (runs === high) assert.ok(a.includes(name))
  assert.ok(a.includes('— ' + high + ' run'))
})
await check('What will the weather be tomorrow?', (a) => assert.match(a, /recorded/))
// This deployment has a permanent, completed match with both innings recorded.
if (new URL(base).hostname === 'krikbuzz-live-app.aman-matchday.workers.dev') {
  const recorded = [
    ['What was the score in the first innings?', /India 66\/0 in 5.0 overs/],
    ['How many wickets did India lose?', /India lost 0 wickets/],
    ['Who is the most economical bowler?', /Jasprit Bumrah .*7.00 runs per over/],

    ['What was the highest scoring over?', /India over 2 — 18 runs/],
  ]
  for (const [question, pattern] of recorded)
    await check(question.replace('?', '') + ' through ball #1268?', (a, b) => {
      assert.equal(b.seq, 1268)
      assert.match(a, pattern)
    })
  await check('How many runs off the last 6 balls through ball #1268?', (a, b, balls) => {
    // Derive the runs and wickets from the two official score snapshots,
    // independently of the application's per-delivery aggregation.
    const before = balls.find(
      (d) => d.innings === b.innings && d.isLegal && d.score.legalBalls === b.score.legalBalls - 6,
    )
    assert.equal(before.seq, 1261)
    assert.ok(
      a.endsWith(
        b.score.runs -
          before.score.runs +
          ' runs, ' +
          (b.score.wickets - before.score.wickets) +
          ' wicket.',
      ),
    )
  })
}

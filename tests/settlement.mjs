// Deterministic integration check. Advance only the local simulator.
import assert from 'node:assert/strict'
const api = 'http://localhost:8787/api'
const match = '/matches/demo'
async function call(url, data, token) {
  const res = await fetch(api + url, {
    method: data ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  })
  if (!res.ok) throw Error(url + ' ' + res.status)
  return res.json()
}
const { token: admin } = await call('/auth/login', {
  email: process.env.ADMIN_EMAIL,
  password: process.env.ADMIN_PASSWORD,
})
const fans = await Promise.all(
  ['0-5', '6-10', '11+'].map(async (bucket) => ({
    ...(await call('/auth/signup', {
      email: crypto.randomUUID() + '@example.com',
      name: 'Over fan',
      password: crypto.randomUUID(),
    })),
    bucket,
  })),
)
let snap = await call(match)
while (!snap.nextPrediction || snap.nextPrediction.innings !== 1 || snap.nextPrediction.over >= 5) {
  await call(match + '/simulate', {}, admin)
  snap = await call(match)
}
const n = snap.nextPrediction
await Promise.all(
  fans.map((f) => call(match + '/predictions', { ...n, bucket: f.bucket }, f.token)),
)
const { poll } = await call(match)
assert.deepEqual(
  poll.counts,
  snap.poll.counts.map((c) => c + 1),
)
for (let t = 0; t < 25; t++) {
  const ball = await call(match + '/simulate', {}, admin)
  if (ball.cycle === n.cycle && ball.innings === n.innings && ball.over === n.over && ball.overEnd)
    break
}
const data = await call(match)
const total = data.game.innings[n.innings - 1].totals[n.over - 1]
const scores = total < 6 ? [10, 3, 0] : total < 11 ? [3, 10, 3] : [0, 3, 10]
async function verify() {
  const { leaderboard } = await call(match + '/leaderboard')
  for (const [i, f] of fans.entries()) {
    const p = (await call(match + '/predictions/me', null, f.token)).predictions[0]
    assert.equal(p.status, 'settled')
    assert.equal(p.actual, total)
    const moment = await call(match + '/moments/' + p.endSeq)
    assert.ok(moment.balls.some((b) => b.seq === p.endSeq && b.over === n.over && b.overEnd))
    const lifetime = await call(match + '/leaderboard?scope=all')
    assert.equal(lifetime.leaderboard.find((r) => r.id === f.user.id).points, scores[i])
    assert.equal(p.points, scores[i])
    assert.equal(leaderboard.find((r) => r.id === f.user.id).points, scores[i])
  }
}
await verify()
await call(match + '/simulate', {}, admin)
await verify()
console.log('PASS all three buckets settled once, leaderboard verified', { total, scores })

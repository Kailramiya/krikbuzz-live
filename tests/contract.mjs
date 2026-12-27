import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
const base = process.env.BASE_URL || 'http://localhost:8787'
const path = '/api/matches/demo'
let token
async function call(url, body, status = 200, auth = token) {
  const res = await fetch(base + url, {
    headers: {
      ...(auth ? { Authorization: 'Bearer ' + auth } : {}),
      'Content-Type': 'application/json',
    },
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  })
  const data = await res.json()
  assert.ok(
    [status].flat().includes(res.status),
    url + ' returned ' + res.status + ' ' + (data.error || ''),
  )
  return data
}
assert.deepEqual(await call('/api/health'), { status: 'ok' })
await call(path + '/alerts', {}, 401)
await call(path + '/reactions', {}, 401)
const account = {
  email: randomUUID() + '@example.com',
  password: randomUUID(),
  name: 'Match tester',
  role: 'admin',
}
const signup = await call('/api/auth/signup', account, [200, 201])
assert.equal(signup.user.role, 'fan')
assert.ok(signup.token)
await call('/api/auth/signup', account, 409)
await call('/api/auth/login', { ...account, password: 'invalid' }, 401)
await call(path + '/simulate', {}, 401)
token = (await call('/api/auth/login', account)).token
assert.equal((await call('/api/auth/me')).user.id, signup.user.id)
await call(path + '/simulate', {}, 403)
if (process.env.ADMIN_PASSWORD) {
  const admin = await call('/api/auth/login', {
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
  })
  assert.equal(admin.user.role, 'admin')
  assert.equal((await call(path + '/simulate', {}, 200, admin.token)).type, 'ball')
}
console.log('PASS health, signup, login, authorization')
const snapshot = (await call('/api/matches')).matches[0]
await call(path + '/alerts', { action: 'subscribe' }, 400)
await call(path + '/reactions', { reaction: 'Fire', cycle: -1 }, 409)
await call(path + '/reactions', { reaction: 'Cheer', cycle: snapshot.game.cycle })
await call(path + '/moments/invalid', null, 400)
assert.equal(snapshot.id, 'demo')
const { balls } = await call(path + '/balls?since=' + Math.max(0, snapshot.seq - 3))
assert.ok(balls.length > 0)
for (let k = 0; k < balls.length; k++) {
  assert.equal(balls[k].seq, Math.max(0, snapshot.seq - 3) + 1 + k)
  assert.ok(balls[k].commentary)
}
await call(path + '/balls?since=invalid', null, 400)
await call('/api/matches/invalid/balls', null, 404)
await call(path + '/predictions', { bucket: '7-10' }, 400)
let target
for (let n = 0; n < 14; n++) {
  target = (await call(path)).nextPrediction
  if (target && target.over !== 1) break
  await wait(2000)
}
assert.ok(target)
const results = await Promise.all(
  [0, 1, 2].map(() =>
    fetch(base + path + '/predictions', {
      method: 'POST',
      body: JSON.stringify({ ...target, bucket: '6-10' }),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    }).then((r) => r.status),
  ),
)
assert.deepEqual(results.sort(), [201, 409, 409])
await call(path + '/predictions', { innings: 1, over: 1, bucket: '11+' }, 409)
assert.ok((await call(path + '/predictions/me')).predictions.length)
assert.ok(Array.isArray((await call(path + '/leaderboard')).leaderboard))
console.log('PASS sequenced deliveries, invalid inputs, locking and concurrent predictions')
await call(path + '/chat', { text: 'you idiot' }, 422)
if (!process.env.BASE_URL) {
  for (let i = 0; i < 4; i++) await call(path + '/chat', { text: 'Great shot ' + i }, 201)
  await call(path + '/chat', { text: 'Too soon' }, 429)
  assert.ok((await call(path + '/chat')).messages.length >= 4)
} else {
  await call(path + '/chat', { text: 'What a match!' }, 201)
}
const a = await call(path + '/ask', { question: 'Who is the top scorer?' })
assert.match(a.answer, /run[s]?\./)
const b = await call(path + '/ask', { question: 'What will the score be tomorrow?' })
assert.match(b.answer, /recorded/)
await call('/api/auth/logout', {})
await call('/api/auth/me', null, 401)
console.log('PASS chat, moderation, grounded answer, refusal and logout', a.answer)

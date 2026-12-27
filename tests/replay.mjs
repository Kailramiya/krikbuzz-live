// A spectator reconnects far behind while another sees the live feed.
// Force a local delivery during replay to exercise the handoff deterministically.
import assert from 'node:assert/strict'
const base = process.env.BASE_URL || 'http://localhost:8787'
const match = base + '/api/matches/demo'
const { seq } = await (await fetch(match)).json()
const url = base.replace(/^http/, 'ws') + '/ws?matchId=demo&since='
let fire, admin
if (!process.env.BASE_URL && process.env.ADMIN_PASSWORD) {
  const res = await fetch(base + '/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }),
  })
  assert.equal(res.status, 200)
  admin = (await res.json()).token
}
let last = seq,
  liveCount = 0
const sockets = []
const start = Math.max(0, seq - 1300)
const connect = (cursor, backlog) =>
  new Promise((resolve, reject) => {
    const ws = new WebSocket(url + cursor)
    sockets.push(ws)
    const timeout = setTimeout(() => reject(Error('Sync timeout')), 20000)
    ws.onerror = () => reject(Error('Socket failed'))
    let synced = false
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data)
      if (m.type === 'ball') {
        assert.equal(m.seq, ++cursor)
        if (backlog && cursor === start + 2 && admin)
          fire = fetch(match + '/simulate', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + admin },
          }).then((r) => r.json())
        if (!backlog) {
          last = m.seq
          liveCount++
        }
        if (backlog && synced) {
          clearTimeout(timeout)
          resolve(cursor)
        }
      } else if (m.type === 'sync_complete') {
        assert.equal(synced, false)
        assert.equal(m.seq, cursor)
        synced = true
        if (!backlog) {
          clearTimeout(timeout)
          resolve(cursor)
        }
      }
    }
  })
try {
  await connect(seq, false)
  const end = await connect(start, true)
  await new Promise((r) => setTimeout(r, 250))
  assert.ok(last >= end && liveCount > 0)
  if (fire) assert.ok((await fire).seq <= last)
  console.log('PASS replay and live overlap', { start, end, liveCount })
} finally {
  for (const socket of sockets) socket.close()
}

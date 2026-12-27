import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
const { values } = parseArgs({
  options: {
    clients: { type: 'string', default: '50' },
    duration: { type: 'string', default: '60' },
  },
})
const base = process.env.BASE_URL || 'http://localhost:8787'
const count = Number(values.clients),
  seconds = Number(values.duration)
const match = base + '/api/matches/demo'
async function sample() {
  const start = Date.now()
  const r = await fetch(match)
  if (!r.ok) throw Error('Snapshot failed ' + r.status)
  const { serverTime, seq } = await r.json()
  const end = Date.now()
  return { rtt: end - start, offset: serverTime - (end + start) / 2, seq }
}
const samples = []
for (let i = 0; i < 5; i++) samples.push(await sample())
const { offset, rtt } = samples.sort((a, b) => a.rtt - b.rtt)[0]
const start = (await sample()).seq
const fans = Array.from({ length: count }, () => ({
  seq: start,
  missed: 0,
  duplicate: 0,
  replay: 0,
  latencies: new Map(),
}))
let recording = false,
  closed = 0
async function connect(fan) {
  return new Promise((resolve, reject) => {
    const ws = (fan.ws = new WebSocket(
      base.replace(/^http/, 'ws') + '/ws?matchId=demo&since=' + fan.seq,
    ))
    let synced = false
    const timer = setTimeout(() => reject(Error('Replay exceeded 20 seconds')), 20000)
    ws.onerror = () => reject(Error('WebSocket connection failed'))
    ws.onclose = () => {
      if (recording && !fan.offline) closed++
    }
    ws.onmessage = ({ data }) => {
      const received = Date.now() + offset
      const event = JSON.parse(data)
      if (event.type === 'sync_complete') {
        if (fan.seq !== event.seq) reject(Error('Replay incomplete'))
        synced = true
        clearTimeout(timer)
        resolve()
      }
      if (event.type !== 'ball') return
      if (event.seq <= fan.seq) fan.duplicate++
      if (event.seq > fan.seq + 1) fan.missed += event.seq - fan.seq - 1
      if (synced) fan.latencies.set(event.seq, received - event.timestamp)
      else if (recording) fan.replay++
      fan.seq = event.seq
    }
  })
}
await Promise.all(fans.map(connect))
const first = Math.max(...fans.map((f) => f.seq))
console.log('Connected', count, 'clients, starting after sequence', first)
recording = true
const subset = fans.slice(0, Math.max(1, Math.floor(count / 5)))
await sleep(seconds * 300)
for (const fan of subset) {
  fan.offline = true
  fan.ws.close()
}
await sleep(Math.min(8000, seconds * 350))
await Promise.all(subset.map((fan) => connect(fan)))
for (const fan of subset) fan.offline = false
await sleep(seconds * 700 - Math.min(8000, seconds * 350))
const last = (await sample()).seq
await sleep(1100)
recording = false
for (const fan of fans) fan.ws.close()
const { balls } = await (await fetch(match + '/balls?since=' + first)).json()
const timeline = balls.filter((b) => b.seq <= last)
const delays = fans
  .flatMap((f) =>
    [...f.latencies].filter(([seq]) => seq > first && seq <= last).map(([, ms]) => ms),
  )
  .sort((a, b) => a - b)
const missing = fans.reduce((n, f) => n + f.missed + Math.max(0, last - f.seq), 0)
const duplicate = fans.reduce((n, f) => n + f.duplicate, 0)
const replayed = subset.reduce((n, f) => n + f.replay, 0)
const maxGap = Math.max(...timeline.slice(1).map((b, i) => b.timestamp - timeline[i].timestamp))
const report = {
  base,
  clients: count,
  seconds,
  from: first + 1,
  to: last,
  balls: timeline.length,
  expected: timeline.length * count,
  live: delays.length,
  replayed,
  missing,
  duplicate,
  closed,
  clockOffsetMs: offset,
  calibrationRoundTripMs: rtt,
  p50Ms: delays[Math.floor(delays.length * 0.5)],
  p95Ms: delays[Math.floor(delays.length * 0.95)],
  maxMs: delays.at(-1),
  maxGapMs: maxGap,
}
console.log(JSON.stringify(report, null, 2))
if (
  closed ||
  duplicate ||
  missing ||
  maxGap > 3000 ||
  delays.at(-1) >= 1000 ||
  timeline.length !== last - first ||
  delays.length + replayed !== report.expected ||
  timeline.length < 2 ||
  !subset.every((f) => f.replay > 0)
)
  process.exitCode = 1

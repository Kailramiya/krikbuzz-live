import { DurableObject } from 'cloudflare:workers'
import { Hono } from 'hono'
import { alertAction, readKeys, sendWicket } from './alerts'
import { z } from 'zod'
import { Accounts, fail, signup, login, type Secrets } from './auth'
import { askMatch, moderate, commentary, variants, summarize, freshLine } from './ai'
import {
  fresh,
  deliver,
  current,
  eligible,
  reward,
  buckets,
  reactionNames,
  roll,
  type Game,
  type Ball,
  type Bucket,
  type Outcome,
} from '../shared/cricket'
type Env = Secrets & { MATCH: DurableObjectNamespace<Match>; AI?: Ai; VAPID_KEYS?: string }
const interval = 2500
const prediction = z.object({
  innings: z.number().int(),
  over: z.number().int(),
  bucket: z.enum(buckets),
  cycle: z.number().int().optional(),
})
const body = async (req: Request) => req.json().catch(() => null)
function cursor(req: Request) {
  const value = new URL(req.url).searchParams.get('since') ?? '0'
  return /^\d+$/.test(value) && Number.isSafeInteger(+value) ? +value : -1
}
export default {
  fetch(req: Request, env: Env) {
    const url = new URL(req.url)
    if (url.pathname === '/api/health' && req.method === 'GET')
      return Response.json({ status: 'ok' })
    return env.MATCH.getByName('demo').fetch(req)
  },
}
export class Match extends DurableObject<Env> {
  private app = new Hono()
  private db: SqlStorage
  private accounts: Accounts
  private game: Game = fresh()
  private start = 1
  private lastTime = 0
  private random = roll(crypto.getRandomValues(new Uint32Array(1))[0] || 1)
  private cheers = { Cheer: 0, Fire: 0, Clap: 0 }
  private replaying = new Set<WebSocket>()
  private windows = new Map<string, number[]>()
  private library = new Map<Outcome, string[]>()
  private pushKeys = readKeys(this.env.VAPID_KEYS)
  private pending = new Map<Outcome, number>()
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    const db = (this.db = ctx.storage.sql)
    db.exec(
      'CREATE TABLE IF NOT EXISTS alerts(endpoint TEXT PRIMARY KEY, user_id TEXT, cycle INTEGER, subscription TEXT)',
    )
    this.accounts = new Accounts(db, env)
    db.exec(
      'CREATE TABLE IF NOT EXISTS chat_windows(user_id TEXT PRIMARY KEY, times TEXT, updated INTEGER) WITHOUT ROWID',
    )
    db.exec('CREATE INDEX IF NOT EXISTS by_chat_activity ON chat_windows(updated)')
    db.exec('CREATE TABLE IF NOT EXISTS balls(seq INTEGER PRIMARY KEY, start INTEGER, data TEXT)')
    db.exec(
      "CREATE TABLE IF NOT EXISTS predictions(user_id TEXT,cycle INTEGER,innings INTEGER, over INTEGER,bucket TEXT,points INTEGER DEFAULT 0,status TEXT DEFAULT 'pending',PRIMARY KEY(user_id,cycle,innings,over))",
    )
    db.exec(
      'CREATE TABLE IF NOT EXISTS over_results(cycle INTEGER, innings INTEGER,over INTEGER,total INTEGER,seq INTEGER, PRIMARY KEY(cycle,innings,over)) WITHOUT ROWID',
    )
    db.exec('CREATE INDEX IF NOT EXISTS by_over ON predictions(cycle,innings,over,status)')
    db.exec(
      'CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY, user_id TEXT,text TEXT,timestamp INTEGER)',
    )
    db.exec('CREATE TABLE IF NOT EXISTS commentary_cache(event TEXT PRIMARY KEY, variants TEXT)')
    db.exec('CREATE TABLE IF NOT EXISTS innings_summaries(seq INTEGER PRIMARY KEY, data TEXT)')
    for (const row of db.exec("SELECT * FROM commentary_cache WHERE event LIKE 'v2:%'"))
      this.library.set(String(row.event).slice(3) as Outcome, JSON.parse(String(row.variants)))
    const last = db.exec('SELECT start FROM balls ORDER BY seq DESC LIMIT 1').toArray()[0]
    if (last) {
      this.start = Number(last.start)
      const history = this.balls(this.start - 1)
      this.game = fresh(history[0].cycle, this.start - 1)
      for (const b of history) {
        deliver(this.game, b.outcome, b.timestamp)
        this.lastTime = b.timestamp
      }
    }
    this.routes()
  }
  private balls(since: number) {
    return this.db
      .exec<{ data: string }>('SELECT data FROM balls WHERE seq>? ORDER BY seq', since)
      .toArray()
      .map((row) => JSON.parse(row.data) as Ball)
  }
  // Each logged delivery carries its cycle's first sequence, so a shared
  // moment needs two indexed seeks regardless of the age of the match.
  private cycleFor(seq: number): Ball[] {
    const anchor = this.db
      .exec<{ start: number }>('SELECT start FROM balls WHERE seq=?', seq)
      .toArray()[0]
    if (!anchor) return []
    const balls: Ball[] = []
    for (const row of this.db.exec<{ data: string; start: number }>(
      'SELECT start,data FROM balls WHERE seq>=? ORDER BY seq',
      anchor.start,
    )) {
      if (row.start !== anchor.start) break
      balls.push(JSON.parse(row.data))
    }
    return balls
  }
  private poll() {
    const n = eligible(this.game)
    if (!n) return null
    const counts = [0, 0, 0]
    for (const r of this.db.exec<{ bucket: Bucket; n: number }>(
      'SELECT bucket,count(*) n FROM predictions WHERE cycle=? AND innings=? AND over=? GROUP BY bucket',
      n.cycle,
      n.innings,
      n.over,
    )) {
      counts[buckets.indexOf(r.bucket)] = r.n
    }
    return { ...n, counts }
  }
  private leaderboard(all = false) {
    return this.db
      .exec(
        `SELECT u.id,u.name,sum(p.points) points,count(*) total,sum(p.points=10) correct FROM predictions p JOIN users u ON u.id=p.user_id WHERE ${all ? '' : 'cycle=? AND '}status='settled' GROUP BY user_id ORDER BY points DESC,correct DESC,min(p.rowid)`,
        ...(all ? [] : [this.game.cycle]),
      )
      .toArray()
  }
  private broadcast(event: unknown) {
    const text = JSON.stringify(event)
    for (const socket of this.ctx.getWebSockets()) {
      if (this.replaying.has(socket)) continue
      try {
        socket.send(text)
      } catch {
        socket.close(1011, 'Reconnect')
      }
    }
  }
  private limit(key: string, max: number, ms: number) {
    const now = Date.now()
    // Persist the mandatory chat limit across dormancy and deployments.
    const chatUser = key.startsWith('chat:') ? key.slice(5) : null
    const row = chatUser
      ? this.db
          .exec<{ times: string }>('SELECT times FROM chat_windows WHERE user_id=?', chatUser)
          .toArray()[0]
      : null
    const times: number[] = chatUser
      ? row
        ? JSON.parse(row.times)
        : []
      : this.windows.get(key) || []
    const recent = times.filter((t) => t > now - ms)
    if (recent.length >= max) {
      const retryAfter = Math.ceil((recent[0] + ms - now) / 1000)
      return Response.json(
        { error: 'Please wait before trying again.', retryAfter },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } },
      )
    }
    recent.push(now)
    if (chatUser) {
      this.db.exec(
        'INSERT INTO chat_windows VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET times=excluded.times,updated=excluded.updated',
        chatUser,
        JSON.stringify(recent),
        now,
      )
      return
    }
    this.windows.set(key, recent)
    if (this.windows.size > 2000)
      for (const [k, list] of this.windows) if (list.at(-1)! <= now - 60000) this.windows.delete(k)
  }
  private snapshot() {
    const summary = this.db
      .exec<{ data: string }>('SELECT data FROM innings_summaries ORDER BY seq DESC LIMIT 1')
      .toArray()[0]
    return {
      summary: summary ? JSON.parse(summary.data) : null,
      id: 'demo',
      matchId: 'demo',
      seq: this.game.seq,
      cycle: this.game.cycle,
      innings: this.game.innings.length,
      over: current(this.game).totals.length,
      nextPrediction: eligible(this.game),
      poll: this.poll(),
      cheers: this.cheers,
      game: this.game,
      serverTime: Date.now(),
      ai: !!this.env.AI,
    }
  }
  private async enrich(b: Ball) {
    const lines = await variants(this.env.AI!, b.outcome)
    if (!lines.length) return
    this.library.set(b.outcome, lines)
    this.db.exec(
      'INSERT OR REPLACE INTO commentary_cache VALUES(?,?)',
      'v2:' + b.outcome,
      JSON.stringify(lines),
    )
    // Repair any provisional commentary from the warm-up window, preserving scores.
    for (const ball of this.balls(Math.max(0, b.seq - 500))) {
      if (ball.outcome !== b.outcome) continue
      ball.commentary = commentary(ball, lines)
      ball.source = 'ai'
      this.db.exec('UPDATE balls SET data=? WHERE seq=?', JSON.stringify(ball), ball.seq)
      if (ball.cycle === this.game.cycle)
        this.broadcast({ type: 'commentary', ballSeq: ball.seq, commentary: ball.commentary })
    }
  }
  private async liveCommentary(b: Ball) {
    const line = await freshLine(this.env.AI!, b)
    if (!line || line === b.commentary) return
    this.db.exec(
      'UPDATE balls SET data=? WHERE seq=?',
      JSON.stringify({ ...b, commentary: line, source: 'ai', generation: 'live' }),
      b.seq,
    )
    this.broadcast({ type: 'commentary', ballSeq: b.seq, commentary: line })
  }
  private async notifyWickets(b: Ball, team: number) {
    const keys = this.pushKeys
    if (!keys) return
    const rows = this.db
      .exec<{ endpoint: string; subscription: string }>(
        'SELECT endpoint,subscription FROM alerts WHERE cycle=?',
        b.cycle,
      )
      .toArray()
    // Keep push fan-out separate from scoring and within the connection budget.
    for (let n = 0; n < rows.length; n += 4) {
      const results = await Promise.allSettled(
        rows.slice(n, n + 4).map(async (row) => {
          const status = await sendWicket(
            keys.priv,
            JSON.parse(row.subscription),
            b,
            team,
            'https://krikbuzz-live-app.aman-matchday.workers.dev/',
          )

          if (status === 404 || status === 410)
            this.db.exec('DELETE FROM alerts WHERE endpoint=? AND cycle=?', row.endpoint, b.cycle)
          else if (status >= 400) console.warn('Wicket notification unavailable', status)
        }),
      )
      for (const r of results)
        if (r.status === 'rejected') console.warn('Wicket delivery error', r.reason?.name)
    }
  }
  private tick() {
    const g = structuredClone(this.game)
    const b = deliver(g, this.random(), Date.now())
    const start = b.cycle === this.game.cycle ? this.start : b.seq
    const lines = this.library.get(b.outcome)
    b.commentary = commentary(b, lines)
    if (lines) b.source = 'ai'
    const i = current(g)
    this.ctx.storage.transactionSync(() => {
      this.db.exec('INSERT INTO balls VALUES(?,?,?)', b.seq, start, JSON.stringify(b))
      if (b.overEnd) {
        const total = i.totals[b.over - 1]
        this.db.exec(
          'INSERT INTO over_results VALUES(?,?,?,?,?)',
          b.cycle,
          b.innings,
          b.over,
          total,
          b.seq,
        )
        for (const bucket of buckets) {
          this.db.exec(
            "UPDATE predictions SET points=?,status='settled' WHERE cycle=? AND innings=? AND over=? AND bucket=? AND status='pending'",
            reward(bucket, total),
            b.cycle,
            b.innings,
            b.over,
            bucket,
          )
        }
        if (b.inningsEnd)
          this.db.exec(
            "UPDATE predictions SET status='void' WHERE cycle=? AND innings=? AND over>? AND status='pending'",
            b.cycle,
            b.innings,
            b.over,
          )
      }
    })
    this.game = g
    this.start = start
    this.lastTime = b.timestamp
    if (start === b.seq) {
      this.cheers = { Cheer: 0, Fire: 0, Clap: 0 }
      this.broadcast({ type: 'match_start', cycle: b.cycle })
    }
    this.broadcast(b)
    if (b.ball === 1 || b.inningsEnd) this.broadcast({ type: 'poll', poll: this.poll() })
    if (start === b.seq) this.db.exec('DELETE FROM alerts WHERE cycle<?', b.cycle)
    if (b.isWicket) this.ctx.waitUntil(this.notifyWickets(b, i.team))
    if (b.seq % 240 === 0) {
      this.db.exec('DELETE FROM chat_windows WHERE updated<=?', b.timestamp - 10000)
      this.db.exec('DELETE FROM sessions WHERE expires<=?', b.timestamp)
    }
    if (b.overEnd) {
      this.broadcast({
        type: 'prediction_result',
        cycle: b.cycle,
        innings: b.innings,
        over: b.over,
        runs: i.totals[b.over - 1],
      })
      this.broadcast({ type: 'leaderboard', leaderboard: this.leaderboard() })
    }
    if (b.inningsEnd) {
      this.broadcast({ type: 'innings_end', innings: b.innings, score: b.score })
      this.ctx.waitUntil(
        summarize(this.env.AI, g).then((summary) => {
          this.db.exec(
            'INSERT OR IGNORE INTO innings_summaries VALUES(?,?)',
            b.seq,
            JSON.stringify(summary),
          )
          const newest = this.db
            .exec<{ seq: number }>('SELECT seq FROM innings_summaries ORDER BY seq DESC LIMIT 1')
            .one()
          if (newest.seq === b.seq) this.broadcast({ type: 'summary', summary })
        }),
      )
    }
    if (g.result) this.broadcast({ type: 'match_end', result: g.result })
    if (this.env.AI && !lines && Date.now() > (this.pending.get(b.outcome) || 0)) {
      this.pending.set(b.outcome, Date.now() + 15000)
      this.ctx.waitUntil(this.enrich(b).catch(() => console.warn('Commentary delayed', b.seq)))
    } else if (this.env.AI && lines && this.ctx.getWebSockets().length) {
      // Reserve AI capacity for chat and questions after 4,000 active deliveries/day.
      const day = Math.floor(b.timestamp / 86400000)
      const key = 'calls:' + day
      const used = Number(
        this.db.exec('SELECT variants FROM commentary_cache WHERE event=?', key).toArray()[0]
          ?.variants || 0,
      )
      if (used < 4000) {
        this.db.exec(
          'INSERT INTO commentary_cache VALUES(?,?) ON CONFLICT(event) DO UPDATE SET variants=excluded.variants',
          key,
          String(used + 1),
        )
        this.ctx.waitUntil(
          this.liveCommentary(b).catch(() => console.warn('Keeping cached commentary', b.seq)),
        )
      }
    }
    return b
  }
  async alarm() {
    const now = Date.now()
    if (now >= this.lastTime + interval - 20) this.tick()
    await this.ctx.storage.setAlarm(this.lastTime + interval)
  }
  async fetch(req: Request) {
    if ((await this.ctx.storage.getAlarm()) === null) {
      if (this.lastTime + interval <= Date.now()) this.tick()
      await this.ctx.storage.setAlarm(this.lastTime + interval)
    }
    return this.app.fetch(req)
  }
  webSocketClose(ws: WebSocket) {
    ws.close()
  }
  webSocketError(ws: WebSocket) {
    ws.close(1011, 'Reconnect')
  }
  private openSocket(req: Request) {
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return fail('WebSocket required', 426)
    if (new URL(req.url).searchParams.get('matchId') !== 'demo') return fail('Unknown match', 404)
    const since = cursor(req)
    if (since < 0 || since > this.game.seq) return fail('Invalid cursor')
    const pair = new WebSocketPair()
    this.ctx.acceptWebSocket(pair[1])
    this.ctx.waitUntil(this.replaySocket(pair[1], since))
    return new Response(null, { status: 101, webSocket: pair[0] })
  }
  private async replaySocket(socket: WebSocket, cursor: number) {
    // No live broadcast can overtake a replay. Large histories yield between
    // batches, then catch up to the moving head. The final read, sync marker
    // and removal from this set remain in one uninterrupted turn.
    this.replaying.add(socket)
    try {
      while (cursor < this.game.seq) {
        if (socket.readyState !== WebSocket.OPEN) return
        const end = Math.min(this.game.seq, cursor + 256)
        for (const row of this.db.exec<{ seq: number; data: string }>(
          'SELECT seq,data FROM balls WHERE seq>? AND seq<=? ORDER BY seq',
          cursor,
          end,
        )) {
          if (row.seq !== cursor + 1) throw Error('Missing sequence')
          socket.send(row.data)
          cursor = row.seq
        }
        if (cursor !== end) throw Error('Incomplete replay')
        if (cursor < this.game.seq) await new Promise((resolve) => setTimeout(resolve, 10))
      }
      socket.send(JSON.stringify({ type: 'sync_complete', ...this.snapshot() }))
    } catch {
      if (socket.readyState === WebSocket.OPEN) socket.close(1011, 'Resume from last sequence')
    } finally {
      this.replaying.delete(socket)
    }
  }
  private routes() {
    const app = this.app
    app.use('/api/*', async (c, next) => {
      await next()
      c.header('Cache-Control', 'no-store')
    })
    app.onError(() => fail('Match service unavailable. Please retry.', 503))
    app.get('/ws', (c) => this.openSocket(c.req.raw))
    for (const mode of ['signup', 'login'] as const) {
      app.post('/api/auth/' + mode, async (c) => {
        const limited = this.limit('auth:' + c.req.header('CF-Connecting-IP'), 30, 60000)
        if (limited) return limited
        const data = (mode === 'login' ? login : signup).safeParse(await body(c.req.raw))
        if (!data.success)
          return fail(
            mode === 'login'
              ? 'Enter a valid email and password.'
              : 'Enter your name, a valid email and at least 6 password characters (72 bytes maximum).',
          )
        return this.accounts.authenticate(data.data)
      })
    }
    app.get('/api/auth/me', async (c) => {
      const user = await this.accounts.session(c.req.raw)
      return user ? c.json({ user }) : fail('Sign in to continue', 401)
    })
    app.post('/api/auth/logout', async (c) => {
      await this.accounts.session(c.req.raw, true)
      return c.json({ ok: true })
    })
    app.get('/api/matches', (c) => c.json({ matches: [this.snapshot()] }))
    const path = '/api/matches/demo'
    app.get(path, (c) => c.json({ ...this.snapshot(), balls: this.balls(this.start - 1) }))
    app.get(path + '/alerts', (c) => c.json({ publicKey: this.pushKeys?.pub || null }))
    app.post(path + '/alerts', async (c) => {
      const user = await this.accounts.session(c.req.raw)
      if (!user) return fail('Sign in to manage wicket alerts', 401)
      const limited = this.limit('alerts:' + user.id, 12, 60000)
      if (limited) return limited
      const input = alertAction.safeParse(await body(c.req.raw))
      if (!input.success) return fail('Unsupported browser push subscription')
      const data = input.data
      if (data.action === 'disable') {
        this.db.exec('DELETE FROM alerts WHERE endpoint=? AND user_id=?', data.endpoint, user.id)
        return c.json({ enabled: false })
      }
      if (!this.pushKeys) return fail('Push is not configured', 503)
      if (this.game.result || data.cycle !== this.game.cycle)
        return fail('This match ended. Enable alerts for the next one.', 409)
      if (this.db.exec<{ n: number }>('SELECT count(*) n FROM alerts').one().n >= 40)
        return fail('Alert capacity reached for this demo.', 503)
      this.db.exec(
        'INSERT OR REPLACE INTO alerts VALUES(?,?,?,?)',
        data.subscription.endpoint,
        user.id,
        data.cycle,
        JSON.stringify(data.subscription),
      )
      return c.json({ enabled: true, cycle: data.cycle })
    })
    app.get(path + '/moments/:seq', (c) => {
      const seq = Number(c.req.param('seq'))
      if (!Number.isSafeInteger(seq) || seq < 1) return fail('Invalid delivery')
      const balls = this.cycleFor(seq)
      if (!balls.length) return fail('This delivery is not available.', 404)
      return c.json({ balls, seq })
    })
    app.get(path + '/balls', (c) => {
      const since = cursor(c.req.raw)
      if (since < 0) return fail('Invalid cursor')
      // Stream already-serialized deliveries against a fixed committed upper bound.
      const last = this.game.seq
      const db = this.db
      let position = since
      const encoder = new TextEncoder()
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode('{"balls":['))
        },
        pull(controller) {
          if (position >= last) {
            controller.enqueue(encoder.encode(']}'))
            controller.close()
            return
          }
          const batch = db
            .exec<{ seq: number; data: string }>(
              'SELECT seq,data FROM balls WHERE seq>? AND seq<=? ORDER BY seq LIMIT 256',
              position,
              last,
            )
            .toArray()
          if (!batch.length) throw Error('Missing delivery history')
          const chunk = (position === since ? '' : ',') + batch.map((row) => row.data).join(',')
          position = batch[batch.length - 1].seq
          controller.enqueue(encoder.encode(chunk))
        },
      })
      return new Response(stream, {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      })
    })
    app.get(path + '/leaderboard', (c) =>
      c.json({ leaderboard: this.leaderboard(c.req.query('scope') === 'all') }),
    )
    app.get(path + '/predictions/me', async (c) => {
      const user = await this.accounts.session(c.req.raw)
      if (!user) return fail('Sign in to continue', 401)
      return c.json({
        predictions: this.db
          .exec(
            'SELECT p.cycle,p.innings,p.over,bucket,status,points,r.total actual,r.seq endSeq FROM predictions p LEFT JOIN over_results r USING(cycle,innings,over) WHERE user_id=? ORDER BY p.cycle DESC,p.innings DESC,p.over DESC LIMIT 30',
            user.id,
          )
          .toArray(),
      })
    })
    app.post(path + '/predictions', async (c) => {
      const user = await this.accounts.session(c.req.raw)
      if (!user) return fail('Sign in to predict', 401)
      const parsed = prediction.safeParse(await body(c.req.raw))
      if (!parsed.success) return fail('Invalid prediction')
      const { innings, over, bucket, cycle } = parsed.data,
        next = eligible(this.game)
      if (
        !next ||
        next.innings !== innings ||
        next.over !== over ||
        (cycle !== undefined && next.cycle !== cycle)
      )
        return fail('This over is locked. Try the next over.', 409)
      const result = this.db.exec(
        'INSERT OR IGNORE INTO predictions(user_id,cycle,innings,over,bucket) VALUES(?,?,?,?,?)',
        user.id,
        next.cycle,
        innings,
        over,
        bucket,
      )
      if (result.rowsWritten) this.broadcast({ type: 'poll', poll: this.poll() })
      return result.rowsWritten
        ? c.json({ prediction: { ...next, bucket, points: 0, status: 'pending' } }, 201)
        : fail('Prediction already submitted', 409)
    })
    app.post(path + '/simulate', async (c) => {
      const user = await this.accounts.session(c.req.raw)
      if (!user) return fail('Sign in to continue', 401)
      if (user.role !== 'admin') return fail('Admin required', 403)
      return c.json(this.tick())
    })
    app.get(path + '/chat', (c) =>
      c.json({
        messages: this.db
          .exec(
            'SELECT m.id,u.name,m.text,m.timestamp FROM chat m JOIN users u ON u.id=m.user_id ORDER BY m.id DESC LIMIT 60',
          )
          .toArray()
          .reverse(),
      }),
    )
    app.post(path + '/reactions', async (c) => {
      const user = await this.accounts.session(c.req.raw)
      if (!user) return fail('Sign in to react', 401)
      const limited = this.limit('react:' + user.id, 5, 10000)
      if (limited) return limited
      const data = z
        .object({ reaction: z.enum(reactionNames), cycle: z.number().int() })
        .safeParse(await body(c.req.raw))
      if (!data.success) return fail('Unknown reaction')
      if (data.data.cycle !== this.game.cycle) return fail('That match has ended.', 409)
      this.cheers[data.data.reaction]++
      this.broadcast({
        type: 'reaction',
        cycle: this.game.cycle,
        reaction: data.data.reaction,
        cheers: this.cheers,
      })
      return c.json({ cheers: this.cheers })
    })
    app.post(path + '/chat', async (c) => {
      const user = await this.accounts.session(c.req.raw)
      if (!user) return fail('Sign in to chat', 401)
      const data = z
        .object({ text: z.string().trim().min(1).max(300) })
        .safeParse(await body(c.req.raw))
      if (!data.success) return fail('Send 1–300 characters')
      const limited = this.limit('chat:' + user.id, 5, 10000)
      if (limited) return limited
      const { text } = data.data
      const verdict = await moderate(this.env.AI, text)
      if (verdict === 'BLOCK') return fail('Keep it friendly. This message was blocked.', 422)
      if (verdict !== 'ALLOW') return fail('Moderation unavailable. Try again shortly.', 503)
      const timestamp = Date.now()
      const { id } = this.db
        .exec<{ id: number }>(
          'INSERT INTO chat(user_id,text,timestamp) VALUES(?,?,?) RETURNING id',
          user.id,
          text,
          timestamp,
        )
        .one()
      const message = { id, name: user.name, text, timestamp }
      this.broadcast({ type: 'chat', ...message })
      return c.json({ message }, 201)
    })
    app.post(path + '/ask', async (c) => {
      const data = z
        .object({
          question: z.string().trim().min(1).max(300),
          context: z
            .object({ asOf: z.number().int().positive(), player: z.string().max(60).optional() })
            .optional(),
        })
        .safeParse(await body(c.req.raw))
      if (!data.success) return fail('Ask a question of up to 300 characters')
      const limited = this.limit('ask:' + c.req.header('CF-Connecting-IP'), 20, 60000)
      if (limited) return limited
      const g = this.game
      const balls = this.balls(this.start - 1)
      const response = await askMatch(
        this.env.AI,
        data.data.question,
        g,
        balls,
        (seq) => this.cycleFor(seq),
        data.data.context,
      )
      return c.json(response)
    })
    app.notFound(() => fail('Match or endpoint not found', 404))
  }
}

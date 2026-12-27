import { recap, type Recap } from '../shared/analysis'
import { useEffect, useState } from 'react'
import {
  deliver,
  type Ball,
  type Game,
  type User,
  type Rank,
  type Prediction,
  type Chat,
  type Summary,
  type Poll,
  type Cheers,
} from '../shared/cricket'
export const path = '/api/matches/demo'
export function getToken() {
  return sessionStorage.getItem('kb-token')
}
export async function api<T>(endpoint: string, data?: object): Promise<T> {
  const headers: Record<string, string> = {}
  if (getToken()) headers.Authorization = 'Bearer ' + getToken()
  if (data) headers['Content-Type'] = 'application/json'
  const res = await fetch(endpoint, {
    method: data ? 'POST' : 'GET',
    headers,
    body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(10000),
  })
  const body = (await res.json()) as { error?: string; retryAfter?: number }
  if (!res.ok)
    throw new Error(
      (body.error || 'Request failed') +
        (body.retryAfter ? ' Retry in ' + body.retryAfter + 's.' : ''),
    )
  return body as T
}
export type Snapshot = {
  game: Game
  balls: Ball[]
  ai: boolean
  summary?: Summary
  poll?: Poll | null
  cheers?: Cheers
}
function cached(): Snapshot | null {
  try {
    return JSON.parse(localStorage.getItem('kb-score-v1') || 'null')
  } catch {
    return null
  }
}
export function useLive() {
  const [missed, setMissed] = useState<Recap | null>(null)
  const [snapshot, setSnapshot] = useState(cached),
    [status, setStatus] = useState('Connecting')
  const [messages, setMessages] = useState<Chat[]>([]),
    [ranks, setRanks] = useState<Rank[]>([])
  const [user, setUser] = useState<User | null>(null),
    [predictions, setPredictions] = useState<Prediction[]>([])
  const [result, setResult] = useState(''),
    [error, setError] = useState('')
  function refreshPredictions() {
    const token = getToken()
    if (token)
      api<{ predictions: Prediction[] }>(path + '/predictions/me')
        .then((r) => {
          if (token === getToken()) setPredictions(r.predictions)
        })
        .catch(() => {})
  }
  useEffect(() => {
    const offlineStart = !navigator.onLine ? cached() : null
    let syncing = true,
      seenLive = !!offlineStart
    const backlog: Ball[] = []
    let disposed = false,
      ws: WebSocket | undefined,
      retry = 0,
      timer = 0,
      alive = Date.now(),
      snap: Snapshot | null = offlineStart,
      notice = 0
    function store(s: Snapshot) {
      snap = s
      setSnapshot(s)
      try {
        localStorage.setItem('kb-score-v1', JSON.stringify(s))
      } catch {
        /* Private browsing */
      }
    }
    function hydrate() {
      api<{ messages: Chat[] }>(path + '/chat')
        .then(({ messages }) =>
          setMessages((old) =>
            [...messages, ...old.filter((m) => m.id > (messages.at(-1)?.id || 0))].slice(-60),
          ),
        )
        .catch(() => setError('Chat unavailable. Reconnect to retry.'))
      api<{ leaderboard: Rank[] }>(path + '/leaderboard')
        .then((r) => setRanks(r.leaderboard))
        .catch(() => setError('Rankings unavailable. Reconnect to retry.'))
      if (getToken())
        api<{ user: User }>('/api/auth/me')
          .then((r) => {
            if (!getToken()) return
            setUser(r.user)
            refreshPredictions()
          })
          .catch(() => {
            sessionStorage.removeItem('kb-token')
            setUser(null)
          })
    }
    function message(e: MessageEvent) {
      if (!snap) return
      const m = JSON.parse(e.data)
      alive = Date.now()
      if (m.type === 'ball') {
        if (m.seq <= snap.game.seq) return
        if (m.seq !== snap.game.seq + 1) {
          ws?.close()
          return
        }
        if (syncing && seenLive) backlog.push(m)
        const newCycle = m.cycle !== snap.game.cycle
        const game = structuredClone(snap.game)
        deliver(game, m.outcome, m.timestamp)
        const next: Snapshot = {
          ...snap,
          game,
          cheers: newCycle ? undefined : snap.cheers,
          balls: [...snap.balls.filter((b) => b.cycle === m.cycle), m],
        }
        // Keep replay in memory until the server confirms the cursor.
        if (syncing) snap = next
        else store(next)
        if (newCycle && !syncing) {
          setRanks([])
          refreshPredictions()
        }
      } else if (m.type === 'sync_complete') {
        store({
          ...snap,
          game: m.game,
          ai: m.ai,
          summary: m.summary,
          poll: m.poll,
          cheers: m.cheers,
        })
        if (backlog.length) {
          setMissed(recap(backlog))
          backlog.length = 0
        }
        seenLive = true
        syncing = false
        retry = 0
        setStatus('Live')
        setError('')
        hydrate()
      } else if (m.type === 'poll') store({ ...snap, poll: m.poll })
      else if (m.type === 'reaction' && m.cycle === snap.game.cycle)
        store({ ...snap, cheers: m.cheers })
      else if (m.type === 'chat')
        setMessages((old) => (old.some((a) => a.id === m.id) ? old : [...old.slice(-59), m]))
      else if (m.type === 'leaderboard') setRanks(m.leaderboard)
      else if (m.type === 'prediction_result') refreshPredictions()
      else if (m.type === 'match_end') {
        setResult(m.result)
        clearTimeout(notice)
        notice = window.setTimeout(() => setResult(''), 6500)
      } else if (m.type === 'summary') store({ ...snap, summary: m.summary })
      else if (m.type === 'commentary')
        store({
          ...snap,
          balls: snap.balls.map((b) =>
            b.seq === m.ballSeq ? { ...b, commentary: m.commentary, source: 'ai' } : b,
          ),
        })
    }
    function schedule() {
      if (disposed) return
      if (snap) seenLive = true
      setStatus(navigator.onLine ? 'Reconnecting' : 'Offline')
      clearTimeout(timer)
      timer = window.setTimeout(connect, Math.min(10000, 500 * 2 ** retry++) + Math.random() * 300)
    }
    async function connect() {
      if (disposed) return
      clearTimeout(timer)
      if (!navigator.onLine) {
        schedule()
        return
      }
      try {
        if (!snap) {
          const s = await api<Snapshot>(path)
          if (disposed) return
          store(s)
          snap = s
        }
        syncing = true
        setStatus('Syncing')
        const socket = new WebSocket(
          (location.protocol === 'https:' ? 'wss://' : 'ws://') +
            location.host +
            '/ws?matchId=demo&since=' +
            snap.game.seq,
        )
        alive = Date.now()
        ws = socket
        socket.onmessage = message
        socket.onclose = () => {
          if (ws === socket) schedule()
        }
      } catch {
        schedule()
      }
    }
    const offline = () => {
      setStatus('Offline')
      ws?.close()
    }
    const online = () => {
      if (!ws || ws.readyState === 3) void connect()
    }
    const watchdog = window.setInterval(() => {
      if (ws && Date.now() - alive > 9000) ws.close()
    }, 3000)
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    void connect()
    return () => {
      disposed = true
      clearInterval(watchdog)
      clearTimeout(timer)
      clearTimeout(notice)
      ws?.close()
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
    }
  }, [])
  return {
    missed,
    setMissed,
    snapshot,
    status,
    messages,
    ranks,
    user,
    setUser,
    predictions,
    setPredictions,
    result,
    error,
    setError,
    refreshPredictions,
  }
}
export type Live = ReturnType<typeof useLive>

import { tabStore, deviceStore } from './storage'
import { replay, recap, type Recap } from '../shared/analysis'
import { useEffect, useState, useRef } from 'react'
import {
  deliver,
  outcomes,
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
  return tabStore.getItem('kb-token')
}
export async function api<T>(endpoint: string, data?: object): Promise<T> {
  const token = getToken()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = 'Bearer ' + token
  if (data) headers['Content-Type'] = 'application/json'
  const res = await fetch(endpoint, {
    method: data ? 'POST' : 'GET',
    headers,
    body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(10000),
  }).catch(() => {
    throw new Error('Connection interrupted. Please try again.')
  })
  if (
    res.status === 401 &&
    token &&
    getToken() === token &&
    !['/api/auth/login', '/api/auth/signup'].includes(endpoint)
  ) {
    tabStore.removeItem('kb-token')
    window.dispatchEvent(new Event('kb-session-ended'))
  }
  const body = (await res.json().catch(() => null)) as {
    error?: string
    retryAfter?: number
  } | null
  if (!res.ok || !body)
    throw new Error(
      (body?.error || 'Service unavailable. Please try again.') +
        (body?.retryAfter ? ' Retry in ' + body.retryAfter + 's.' : ''),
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
    const snap = JSON.parse(deviceStore.getItem('kb-score-v1') || 'null') as Snapshot | null
    if (!snap || !Array.isArray(snap.balls) || !snap.balls.length) return null
    const { balls, game } = snap
    if (
      !Number.isSafeInteger(game?.cycle) ||
      game.cycle < 1 ||
      !Number.isSafeInteger(game.seq) ||
      game.seq !== balls.at(-1)?.seq
    )
      return null
    if (
      balls.some(
        (b, k) =>
          b.cycle !== game.cycle ||
          b.seq !== balls[0].seq + k ||
          !outcomes.includes(b.outcome) ||
          typeof b.commentary !== 'string' ||
          !b.score,
      )
    )
      return null
    const rebuilt = replay(balls, game.seq)
    if (rebuilt.cycle !== game.cycle) return null
    return { ...snap, game: rebuilt }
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
  const predictionRequest = useRef(0)
  function refreshPredictions() {
    const request = ++predictionRequest.current
    const token = getToken()
    if (token)
      api<{ predictions: Prediction[] }>(path + '/predictions/me')
        .then((r) => {
          if (request === predictionRequest.current && token === getToken())
            setPredictions(r.predictions)
        })
        .catch(() => {})
  }
  useEffect(() => {
    const offlineStart = !navigator.onLine ? cached() : null
    let connecting = false,
      hydrateVersion = 0,
      rankVersion = 0,
      sessionRetry = 0
    function sessionEnded() {
      setUser(null)
      setPredictions([])
      setError('Your session ended. Sign in again to chat or predict.')
    }
    function restoreSession(version: number, attempt = 0) {
      const token = getToken()
      if (!token) return
      api<{ user: User }>('/api/auth/me')
        .then(({ user }) => {
          if (disposed || version !== hydrateVersion || token !== getToken()) return
          setUser(user)
          refreshPredictions()
        })
        .catch(() => {
          if (disposed || version !== hydrateVersion || token !== getToken()) return
          if (attempt < 2)
            sessionRetry = window.setTimeout(
              () => restoreSession(version, attempt + 1),
              1000 * (attempt + 1),
            )
          else setError('Could not refresh your account. Retry when connected.')
        })
    }
    let syncing = true,
      seenLive = !!offlineStart
    let backlog: Recap | null = null
    let priority = -1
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
        deviceStore.setItem('kb-score-v1', JSON.stringify(s))
      } catch {
        /* Private browsing */
      }
    }
    function hydrate() {
      const version = ++hydrateVersion
      const rankAtStart = rankVersion
      clearTimeout(sessionRetry)
      restoreSession(version)
      api<{ messages: Chat[] }>(path + '/chat')
        .then(
          ({ messages }) =>
            version === hydrateVersion &&
            setMessages((old) =>
              [...messages, ...old.filter((m) => m.id > (messages.at(-1)?.id || 0))].slice(-60),
            ),
        )
        .catch(
          () => version === hydrateVersion && setError('Chat unavailable. Reconnect to retry.'),
        )
      api<{ leaderboard: Rank[] }>(path + '/leaderboard')
        .then((r) => {
          if (version === hydrateVersion && rankVersion === rankAtStart) setRanks(r.leaderboard)
        })
        .catch(
          () => version === hydrateVersion && setError('Rankings unavailable. Reconnect to retry.'),
        )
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
        if (syncing && seenLive) {
          backlog ??= recap([])
          backlog.runs += m.runs + m.extras
          backlog.count++
          if (m.isWicket) backlog.wickets++
          if (m.runs >= 4) backlog.boundaries++
          const rank = m.isWicket ? 3 : m.runs === 6 ? 2 : m.runs === 4 ? 1 : 0
          if (rank > priority) {
            priority = rank
            backlog.featured = m.seq
          }
        }
        const newCycle = m.cycle !== snap.game.cycle
        // sync_complete supplies the authoritative scorecard. Track only the
        // cursor and current cycle deliveries during a long offline replay.
        const game = syncing
          ? { ...snap.game, seq: m.seq, cycle: m.cycle }
          : structuredClone(snap.game)
        if (!syncing) deliver(game, m.outcome, m.timestamp)
        const next: Snapshot = {
          ...snap,
          game,
          cheers: newCycle ? undefined : snap.cheers,
          balls: newCycle ? [m] : [...snap.balls, m],
        }
        // Keep replay in memory until the server confirms the cursor.
        if (syncing) snap = next
        else store(next)
        if (newCycle && !syncing) {
          rankVersion++
          setRanks([])
          refreshPredictions()
        }
      } else if (m.type === 'sync_complete') {
        if (m.seq !== snap.game.seq || m.cycle !== snap.game.cycle) {
          snap = null
          backlog = null
          priority = -1
          ws?.close()
          return
        }
        store({
          ...snap,
          game: m.game,
          ai: m.ai,
          summary: m.summary,
          poll: m.poll,
          cheers: m.cheers,
        })
        if (backlog) {
          setMissed(backlog)
          backlog = null
          priority = -1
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
      else if (m.type === 'leaderboard') {
        rankVersion++
        setRanks(m.leaderboard)
      } else if (m.type === 'prediction_result') refreshPredictions()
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
      if (disposed || connecting || ws?.readyState === 0 || ws?.readyState === 1) return
      clearTimeout(timer)
      if (!navigator.onLine) {
        schedule()
        return
      }
      connecting = true
      try {
        if (!snap) {
          const s = await api<Snapshot>(path)
          if (disposed) return
          store(s)
          snap = s
        }
        if (!navigator.onLine) {
          schedule()
          return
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
        socket.onmessage = (e) => {
          if (!disposed && ws === socket) message(e)
        }
        socket.onclose = () => {
          if (ws === socket) schedule()
        }
      } catch {
        schedule()
      } finally {
        connecting = false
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
    window.addEventListener('kb-session-ended', sessionEnded)
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    void connect()
    return () => {
      disposed = true
      clearInterval(watchdog)
      clearTimeout(sessionRetry)
      window.removeEventListener('kb-session-ended', sessionEnded)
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
    clearError: () => setError(''),
  }
}
export type Live = ReturnType<typeof useLive>

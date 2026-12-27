import { tabStore } from './storage'
import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import {
  Activity,
  X,
  LogOut,
  MessageCircle,
  Sparkles,
  Target,
  Trophy,
  UserRound,
  WifiOff,
} from 'lucide-react'
import { Alerts } from './Alerts'
import { Auth, Fans, Predict } from './Fans'
import { Standings } from './Standings'
import { Banner, Feed, Scorecard } from './Score'
import { api, useLive } from './live'
import { Insights } from './Insights'
import './style.css'
import './features.css'
const tabs = ['Match centre', 'Scorecard', 'Insights', 'Leaderboard']
const requested = Number(new URLSearchParams(location.search).get('ball'))
const initial = Number.isSafeInteger(requested) && requested > 0 ? requested : null
function App() {
  const live = useLive()
  const { snapshot, status, user, setUser, setPredictions, result } = live
  const [view, setView] = useState(0)
  const [moment, setMoment] = useState<number | null>(initial)
  const [tab, setTab] = useState(initial ? 2 : 0),
    [auth, setAuth] = useState(false),
    [ask, setAsk] = useState(false),
    [side, setSide] = useState('')
  const login = () => setAuth(true)
  function select(n: number, seq: number | null = null) {
    if (n === 2) setView((v) => v + 1)
    if (seq || location.search) history.replaceState(null, '', seq ? '/?ball=' + seq : '/')
    setMoment(seq)
    setTab(n)
    setSide('')
    window.scrollTo({ top: 0 })
  }
  function focus(id: string, q = false) {
    setSide(q ? 'ask' : id)
    setAsk(q)
    requestAnimationFrame(() => {
      const panel = document.getElementById(id)
      panel?.scrollIntoView({ block: 'start' })
      panel
        ?.querySelector<HTMLElement>(
          id === 'predict' ? '.options button:enabled' : '.composer input',
        )
        ?.focus({ preventScroll: true })
    })
  }
  function logout() {
    void api('/api/auth/logout', {}).catch(() => {})
    tabStore.removeItem('kb-token')
    setUser(null)
    setPredictions([])
  }
  return (
    <>
      <header>
        <div className="wrap head-inner">
          <button className="brand" onClick={() => select(0)}>
            <img src="/mark.svg" alt="" />
            Krikbuzz<span>Live</span>
          </button>
          <nav aria-label="Match views">
            {tabs.map((t, n) => (
              <button
                key={t}
                aria-current={tab === n ? 'page' : undefined}
                className={tab === n ? 'chosen' : ''}
                onClick={() => select(n)}
              >
                {t}
              </button>
            ))}
          </nav>
          <div className="head-actions">
            <Alerts live={live} login={login} />
            {user ? (
              <button className="account" aria-label={'Sign out ' + user.name} onClick={logout}>
                <span>{user.name}</span>
                <LogOut size={17} />
              </button>
            ) : (
              <button className="primary" onClick={login}>
                <UserRound size={17} />
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>
      <main className="wrap">
        {!snapshot ? (
          <div className="loading" role="status">
            <img src="/mark.svg" alt="" />
            {status === 'Connecting' ? 'Opening the match…' : 'Waiting for a connection…'}
            <button className="link" onClick={() => location.reload()}>
              Retry
            </button>
          </div>
        ) : (
          <>
            {status !== 'Live' && (
              <div className="offline" role="status">
                <WifiOff size={16} />
                {status} · Last update{' '}
                {new Date(snapshot.balls.at(-1)?.timestamp || Date.now()).toLocaleTimeString()}
              </div>
            )}
            {live.error && (
              <div role="alert" className="error">
                {live.error}{' '}
                <button className="link" onClick={() => location.reload()}>
                  Retry
                </button>
              </div>
            )}
            <Banner game={snapshot.game} status={status} last={snapshot.balls.at(-1)} />
            <div className="mobile-tabs" role="navigation" aria-label="Match views">
              {['Live', 'Scorecard', 'Insights', 'Leaderboard'].map((label, n) => (
                <button
                  key={label}
                  className={tab === n ? 'chosen' : ''}
                  aria-current={tab === n ? 'page' : undefined}
                  onClick={() => select(n)}
                >
                  {label}
                </button>
              ))}
            </div>
            {live.missed && (
              <div className="catchup">
                <div role="status">
                  <strong>While you were away</strong>
                  <p>
                    {live.missed.count} {live.missed.count === 1 ? 'delivery' : 'deliveries'} ·{' '}
                    {live.missed.runs} {live.missed.runs === 1 ? 'run' : 'runs'} ·{' '}
                    {live.missed.wickets} {live.missed.wickets === 1 ? 'wicket' : 'wickets'}
                  </p>
                </div>
                <button
                  className="link"
                  onClick={() => {
                    select(2, live.missed!.featured)
                    live.setMissed(null)
                  }}
                >
                  Replay
                </button>
                <button aria-label="Dismiss recap" onClick={() => live.setMissed(null)}>
                  <X size={16} />
                </button>
              </div>
            )}
            <div className="columns">
              <div className="stack left">
                {tab === 0 ? (
                  <Feed
                    live={status === 'Live'}
                    snapshot={snapshot}
                    onReplay={(seq) => select(2, seq)}
                  />
                ) : tab === 1 ? (
                  <Scorecard {...snapshot} replay={(seq) => select(2, seq)} />
                ) : tab === 2 ? (
                  <Insights
                    key={view}
                    status={status}
                    snapshot={snapshot}
                    moment={moment}
                    goLive={() => select(2)}
                  />
                ) : (
                  <Standings live={live} replay={(seq) => select(2, seq)} />
                )}
              </div>
              <aside className="stack">
                <Predict live={live} login={login} />
                <Fans
                  live={live}
                  login={login}
                  ask={ask}
                  replay={(seq) => select(2, seq)}
                  switchTab={(v) => {
                    setAsk(v)
                    setSide(v ? 'ask' : 'fans')
                  }}
                />
              </aside>
            </div>
            <nav className="bottom" aria-label="Match shortcuts">
              <button
                aria-pressed={!side}
                className={!side ? 'chosen' : ''}
                onClick={() => select(0)}
              >
                <Activity />
                Match
              </button>
              <button
                aria-pressed={side === 'predict'}
                className={side === 'predict' ? 'chosen' : ''}
                onClick={() => focus('predict')}
              >
                <Target />
                Predict
              </button>
              <button
                aria-pressed={side === 'fans'}
                className={side === 'fans' ? 'chosen' : ''}
                onClick={() => focus('fans')}
              >
                <MessageCircle />
                Chat
              </button>
              <button
                aria-pressed={side === 'ask'}
                className={side === 'ask' ? 'chosen' : ''}
                onClick={() => focus('fans', true)}
              >
                <Sparkles />
                Ask
              </button>
            </nav>
          </>
        )}
      </main>
      {auth && (
        <Auth
          close={() => setAuth(false)}
          done={(u) => {
            live.clearError()
            setUser(u)
            live.refreshPredictions()
          }}
        />
      )}
      {result && (
        <div className="toast" role="status">
          <Trophy size={18} />
          {result}
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
if ('serviceWorker' in navigator && import.meta.env.PROD)
  navigator.serviceWorker.register('/sw.js').catch(() => {})

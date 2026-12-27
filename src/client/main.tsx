import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import {
  Activity,
  ClipboardList,
  LogOut,
  MessageCircle,
  Sparkles,
  Target,
  Trophy,
  UserRound,
  WifiOff,
} from 'lucide-react'
import {Alerts} from './Alerts'
import { Auth, Fans, Predict } from './Fans'
import { Banner, Feed, Leaderboard, Scorecard } from './Score'
import { api, useLive } from './live'
import './style.css'
const tabs = ['Match centre', 'Scorecard', 'Leaderboard']
function App() {
  const live = useLive()
  const { snapshot, status, user, setUser, setPredictions, result } = live
  const [tab, setTab] = useState(0),
    [auth, setAuth] = useState(false),
    [ask, setAsk] = useState(false),
    [side, setSide] = useState('')
  const login = () => setAuth(true)
  function select(n: number) {
    setTab(n)
    setSide('')
    window.scrollTo({ top: 0 })
  }
  function focus(id: string, q = false) {
    setSide(q ? 'ask' : id)
    setAsk(q)
    document.getElementById(id)?.scrollIntoView({ block: 'start' })
  }
  function logout() {
    void api('/api/auth/logout', {}).catch(() => {})
    sessionStorage.removeItem('kb-token')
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
          <div className="head-actions"><Alerts live={live} login={login}/>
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
          )}</div>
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
              <div className="offline">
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
            <Banner game={snapshot.game} status={status} />
            <div className="mobile-tabs">
              <button className={tab === 0 ? 'chosen' : ''} onClick={() => select(0)}>
                Live
              </button>
              <button className={tab === 1 ? 'chosen' : ''} onClick={() => select(1)}>
                <ClipboardList />
                Scorecard
              </button>
              <button className={tab === 2 ? 'chosen' : ''} onClick={() => select(2)}>
                <Trophy />
                Leaderboard
              </button>
            </div>
            <div className="columns">
              <div className="stack left">
                {tab === 0 ? (
                  <Feed snapshot={snapshot} />
                ) : tab === 1 ? (
                  <Scorecard {...snapshot} />
                ) : (
                  <Leaderboard ranks={live.ranks} user={user} />
                )}
              </div>
              <aside className="stack">
                <Predict live={live} login={login} />
                <Fans
                  live={live}
                  login={login}
                  ask={ask}
                  switchTab={(v) => {
                    setAsk(v)
                    setSide(v ? 'ask' : 'fans')
                  }}
                />
              </aside>
            </div>
            <nav className="bottom" aria-label="Match shortcuts">
              <button className={!side ? 'chosen' : ''} onClick={() => select(0)}>
                <Activity />
                Match
              </button>
              <button
                className={side === 'predict' ? 'chosen' : ''}
                onClick={() => focus('predict')}
              >
                <Target />
                Predict
              </button>
              <button className={side === 'fans' ? 'chosen' : ''} onClick={() => focus('fans')}>
                <MessageCircle />
                Chat
              </button>
              <button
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
import './features.css'

import { useEffect, useState } from 'react'
import { ChevronRight, History, Trophy } from 'lucide-react'
import { teams, type Rank } from '../shared/cricket'
import { Leaderboard } from './Score'
import { type Live, api, path } from './live'
export function Standings({ live, replay }: { live: Live; replay: (seq: number) => void }) {
  const { ranks, user, predictions } = live
  const [allTime, setAllTime] = useState(false)
  const [lifetime, setLifetime] = useState<Rank[] | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    if (allTime || user)
      api<{ leaderboard: Rank[] }>(path + '/leaderboard?scope=all')
        .then((r) => {
          if (active) {
            setLifetime(r.leaderboard)
            setError(false)
          }
        })
        .catch(() => {
          if (active) setError(true)
        })
    return () => {
      active = false
    }
  }, [allTime, ranks, user])
  const board = allTime ? lifetime : ranks
  const me = board?.find((r) => r.id === user?.id)
  const results = predictions.filter((p) => p.status === 'settled')
  const streak = results.findIndex((p) => p.points !== 10)
  return (
    <>
      <section className="panel leader-panel">
        <div className="scope-tabs">
          <button aria-pressed={!allTime} onClick={() => setAllTime(false)}>
            This match
          </button>
          <button aria-pressed={allTime} onClick={() => setAllTime(true)}>
            All time
          </button>
        </div>
        {me && board && (
          <div className="your-form">
            <Trophy size={24} />
            <div>
              <b>Your rank · #{board.indexOf(me) + 1}</b>
              <span>
                {me.correct} exact from {me.total} predictions
              </span>
            </div>
            <strong>{me.points} pts</strong>
          </div>
        )}
        {allTime && error ? (
          <p className="empty">Reconnect to see lifetime rankings.</p>
        ) : board ? (
          <Leaderboard ranks={board} user={user} allTime={allTime} />
        ) : (
          <p className="empty">Loading standings…</p>
        )}
      </section>
      {user && (
        <section className="panel history">
          <div className="panel-title">
            <h2>
              <History />
              Your predictions
            </h2>
            {results.length > 0 && (
              <span>{streak === -1 ? results.length : streak} exact in a row</span>
            )}
          </div>
          {predictions.length === 0 && (
            <p className="empty">Pick a runs bucket to start tracking your results.</p>
          )}
          {predictions.map((p) => {
            const detail = (
              <>
                <div>
                  <b>
                    {teams[(p.cycle + p.innings - 2) % 2]} · Over {p.over}
                  </b>
                  <small>
                    Match {p.cycle} · Picked {p.bucket}
                    {p.actual != null ? ' · Scored ' + p.actual : ''}
                  </small>
                </div>
                <span className={'reward pts' + p.points}>
                  {p.status === 'settled'
                    ? '+' + p.points + ' pts'
                    : p.status === 'void'
                      ? 'Not played'
                      : 'Pending'}
                </span>
                {p.endSeq && <ChevronRight size={16} />}
              </>
            )
            const id = [p.cycle, p.innings, p.over].join('-')
            return p.endSeq ? (
              <button className="history-row" key={id} onClick={() => replay(p.endSeq!)}>
                {detail}
              </button>
            ) : (
              <div className="history-row" key={id}>
                {detail}
              </div>
            )
          })}
        </section>
      )}
    </>
  )
}

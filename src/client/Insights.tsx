import { useEffect, useState } from 'react'
import {
  ChartSpline,
  ChevronLeft,
  ChevronRight,
  CornerUpLeft,
  FastForward,
  Pause,
  Play,
  Share2,
  Target,
  TimerReset,
} from 'lucide-react'
import { current, overs, teams, type Ball } from '../shared/cricket'
import { recap, replay } from '../shared/analysis'
import { path, api, type Snapshot } from './live'
import { Forecast } from './Forecast'
import { Flag } from './Score'

function Worm({ balls, b }: { balls: Ball[]; b: Ball }) {
  const height = 164,
    width = 550,
    x = (n: number) => 36 + (n * width) / 30
  const max = Math.max(30, Math.ceil(Math.max(...balls.map((a) => a.score.runs)) / 30) * 30)
  const y = (n: number) => height + 12 - (n * height) / max
  const colors = ['#195ce9', '#b67000']
  const team = (n: number) => (b.cycle + n - 2) % 2
  return (
    <div className="worm">
      <div className="legends">
        {[1, 2].map((n) => {
          const a = balls.filter((d) => d.innings === n && d.seq <= b.seq).at(-1)
          return (
            <span key={n}>
              <i style={{ background: colors[team(n)] }} />
              {teams[team(n)]} <b>{a ? a.score.runs + '/' + a.score.wickets : '—'}</b>
            </span>
          )
        })}
        <span>
          <i className="out-dot" /> Wicket
        </span>
      </div>
      <svg
        viewBox="0 0 605 211"
        role="img"
        aria-label="Runs against legal balls, with wickets marked by red dots"
      >
        {[0, 1, 2, 3].map((v) => (
          <g key={v}>
            <line
              x1={36}
              x2={586}
              y1={y((v * max) / 3)}
              y2={y((v * max) / 3)}
              stroke="#dbe4f4"
              strokeDasharray={v ? '5 4' : 'none'}
            />
            <text x={24} y={y((v * max) / 3) + 5} textAnchor="end">
              {(v * max) / 3}
            </text>
          </g>
        ))}
        {[0, 1, 2, 3, 4, 5].map((v) => (
          <text key={v} x={x(v * 6)} y={202} textAnchor="middle">
            {v === 0 ? '0' : v + ' ov'}
          </text>
        ))}
        {[1, 2].map((n) => {
          const series = balls.filter((a) => a.innings === n && a.seq <= b.seq),
            color = colors[team(n)]
          if (!series.length) return null
          return (
            <g key={n}>
              <polyline
                stroke={color}
                fill="none"
                strokeWidth="3.5"
                strokeLinejoin="round"
                points={[
                  '36,176',
                  ...series.map((a) => x(a.score.legalBalls) + ',' + y(a.score.runs)),
                ].join(' ')}
              />
              {series
                .filter((a) => a.isWicket)
                .map((a) => (
                  <circle
                    key={a.seq}
                    cx={x(a.score.legalBalls)}
                    cy={y(a.score.runs)}
                    r="6"
                    stroke="white"
                    strokeWidth="2"
                    fill="#d52647"
                  />
                ))}
            </g>
          )
        })}
        <line
          x1={x(b.score.legalBalls)}
          y1={y(b.score.runs)}
          x2={x(b.score.legalBalls)}
          y2={176}
          stroke="#8294af"
          strokeDasharray="4 3"
        />
        <circle
          cx={x(b.score.legalBalls)}
          cy={y(b.score.runs)}
          r="6"
          stroke="white"
          strokeWidth="2"
          fill={b.isWicket ? '#d52647' : colors[team(b.innings)]}
        />
      </svg>
    </div>
  )
}

type Timeline = { balls: Ball[]; seq: number }
export function Insights({
  snapshot,
  status,
  moment,
  goLive,
}: {
  snapshot: Snapshot
  status: string
  moment: number | null
  goLive: () => void
}) {
  const [paused, setPaused] = useState<Timeline | null>(null)
  const [playing, play] = useState(false)
  const [retry, setRetry] = useState(0)
  const [failed, setFailed] = useState(false)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [load, setLoad] = useState<number | null>(moment)
  const balls = paused?.balls ?? snapshot.balls
  const idx = paused ? balls.findIndex((d) => d.seq === paused.seq) : balls.length - 1
  const b = balls[idx],
    g = paused ? replay(balls, b.seq) : snapshot.game
  const i = current(g),
    list = balls.slice(0, idx + 1).filter((d) => d.innings === b.innings)
  const highlights = list.filter((d) => d.isWicket || d.runs >= 4).reverse()
  useEffect(() => {
    setLoad(moment)
  }, [moment])
  useEffect(() => {
    if (!load) return
    let ignore = false
    play(false)
    setBusy(true)
    setFailed(false)
    setNotice('')
    const local = snapshot.balls.some((b) => b.seq === load)
    const fetchMoment = local
      ? Promise.resolve({ seq: load, balls: snapshot.balls })
      : api<Timeline>(path + '/moments/' + load)
    fetchMoment
      .then((m) => {
        if (!ignore) {
          if (!m.balls.some((b) => b.seq === m.seq)) throw new Error('Missing delivery')
          setPaused(m)
        }
      })
      .catch(() => {
        if (!ignore) {
          setFailed(true)
          setNotice('That replay is unavailable.')
        }
      })
      .finally(() => {
        if (!ignore) setBusy(false)
      })
    return () => {
      ignore = true
    }
  }, [load, retry])
  useEffect(() => {
    if (!playing || !paused) return
    if (idx >= balls.length - 1) {
      play(false)
      return
    }
    const id = setTimeout(() => setPaused({ balls, seq: balls[idx + 1].seq }), 1200)
    return () => clearTimeout(id)
  }, [playing, idx, paused, balls])
  function seek(index: number) {
    play(false)
    setNotice('')
    if (!balls[index]) return
    setFailed(false)
    setLoad(null)
    setBusy(false)
    setPaused({ balls, seq: balls[index].seq })
  }
  function resume() {
    play(false)
    setPaused(null)
    setNotice('')
    setLoad(null)
    setBusy(false)
    goLive()
  }
  useEffect(() => {
    if (paused) history.replaceState(null, '', '/?ball=' + paused.seq)
  }, [paused?.seq])
  async function share() {
    const url = new URL('/', location.origin)
    url.searchParams.set('ball', String(b.seq))
    try {
      if (navigator.share)
        await navigator.share({ title: 'Krikbuzz Live', text: b.commentary, url: url.href })
      else {
        await navigator.clipboard.writeText(url.href)
        setNotice('Replay link copied for delivery #' + b.seq)
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setNotice(url.href)
    }
  }
  const summary = recap(list),
    previous = balls[0].seq - 1
  return (
    <>
      <section className="panel insights">
        <div className="panel-title">
          <h2>
            <ChartSpline />
            Scoring pace
          </h2>
          {paused ? (
            <button className="link" onClick={resume}>
              <FastForward size={16} />
              Back to live
            </button>
          ) : (
            <button className="link" disabled={!previous || busy} onClick={() => setLoad(previous)}>
              <TimerReset size={16} />
              Last match
            </button>
          )}
        </div>
        <div className="timeline">
          <div className="view-context">
            <span>
              {paused ? 'Replay' : status} · Match {b.cycle}
            </span>
            <b>
              {teams[i.team]} · {overs(i.legalBalls)} ov
            </b>
          </div>
          <Worm balls={balls} b={b} />
          <div className="replay">
            <button
              disabled={balls.length < 2 || busy}
              aria-label={playing ? 'Pause replay' : 'Play replay'}
              onClick={() => {
                if (!playing) seek(idx === balls.length - 1 ? 0 : idx)
                play(!playing)
              }}
            >
              {playing ? <Pause /> : <Play />}
            </button>
            <button aria-label="Previous ball" disabled={idx === 0} onClick={() => seek(idx - 1)}>
              <ChevronLeft />
            </button>
            <input
              aria-label="Replay delivery"
              type="range"
              min={1}
              max={balls.length}
              value={idx + 1}
              onChange={(e) => seek(Number(e.target.value) - 1)}
            />
            <button
              aria-label="Next ball"
              disabled={idx === balls.length - 1}
              onClick={() => seek(idx + 1)}
            >
              <ChevronRight />
            </button>
            <button onClick={share} aria-label="Share this ball" title="Share this ball">
              <Share2 />
            </button>
          </div>
          <div className="moment">
            <span className={'chip c' + b.outcome}>{b.outcome}</span>
            <p>
              <strong>
                {b.bowler.split(' ').at(-1)} to {b.batter.split(' ').at(-1)}
              </strong>{' '}
              · #{b.seq} · {idx + 1} of {balls.length}
              <br />
              {b.commentary}
            </p>
          </div>
          {paused && (
            <div className="history-links">
              <button
                className="link"
                disabled={busy || !previous}
                onClick={() => setLoad(previous)}
              >
                <ChevronLeft size={15} />
                Earlier match
              </button>
              <button className="link" onClick={() => seek(0)}>
                <CornerUpLeft size={15} />
                First ball
              </button>
            </div>
          )}
          {(busy || notice) && (
            <p className="notice" role="status">
              {busy ? 'Opening replay…' : notice}
              {failed && !busy && (
                <>
                  <button className="link" onClick={() => setRetry((r) => r + 1)}>
                    Retry replay
                  </button>
                  {!paused && (
                    <button className="link" onClick={resume}>
                      Return to live
                    </button>
                  )}
                </>
              )}
            </p>
          )}
        </div>
      </section>
      <Forecast game={g} />
      <section className="panel">
        <div className="panel-title">
          <h2>
            <Flag team={i.team} />
            {teams[i.team]} breakdown
          </h2>
        </div>
        <div className="statline">
          {[
            [list.filter((d) => d.outcome === '0').length, 'Dot balls'],
            [summary.boundaries, 'Boundaries'],
            [i.extras, 'Extras'],
            [i.partnership, 'Partnership'],
          ].map(([v, label]) => (
            <div key={label}>
              <b>{v}</b>
              <span>{label}</span>
            </div>
          ))}
        </div>
        <div className="over-bars">
          {i.totals.map((n, k) => {
            const over = list.filter((d) => d.over === k + 1)
            return (
              <button key={k} onClick={() => seek(balls.indexOf(over.at(-1)!))}>
                <span>Over {k + 1}</span>
                <div>
                  <i style={{ width: (100 * n) / Math.max(...i.totals, 1) + '%' }} />
                </div>
                <b>{n}</b>
                <span className="sr-only"> runs, review over</span>
                <ChevronRight size={16} />
              </button>
            )
          })}
        </div>
      </section>
      <section className="panel">
        <div className="panel-title">
          <h2>
            <Target />
            Key moments
          </h2>
          <span>{highlights.length} plays</span>
        </div>
        {highlights.map((a) => (
          <button className="highlight-row" key={a.seq} onClick={() => seek(balls.indexOf(a))}>
            <span>
              {a.over - 1}.{a.ball}
            </span>
            <span className={'chip c' + a.outcome}>{a.outcome}</span>
            <span>{a.commentary}</span>
            <ChevronRight size={17} />
          </button>
        ))}
        {!highlights.length && <p className="empty">Boundaries and wickets will appear here.</p>}
      </section>
    </>
  )
}

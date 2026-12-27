import { Fragment, memo, useState, useEffect, useRef } from 'react'
import {
  Activity,
  ChartNoAxesColumn,
  ChevronDown,
  PlayCircle,
  Radio,
  Trophy,
  Sparkles,
} from 'lucide-react'
import {
  current,
  overs,
  rate,
  teams,
  type Ball,
  type Game,
  type Innings,
  type Outcome,
  type Rank,
  type User,
} from '../shared/cricket'
import { AudioFeed } from './AudioFeed'
import { Player, type PlayerSelection } from './Player'
import type { Snapshot } from './live'
export const Stadium = memo(function Stadium() {
  return (
    <svg aria-hidden="true" className="stadium" viewBox="0 0 1140 255" preserveAspectRatio="none">
      <defs>
        <radialGradient id="glow">
          <stop stopColor="#dcefff" stopOpacity=".97" />
          <stop offset=".22" stopColor="#86c5ff" stopOpacity=".68" />
          <stop offset=".58" stopColor="#468fff" stopOpacity=".36" />
          <stop offset="1" stopColor="#2f7ce8" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="field" x2="0" y2="1">
          <stop stopColor="#1c6adc" />
          <stop offset="1" stopColor="#061a50" />
        </linearGradient>
        <pattern id="crowd" width="163" height="23" patternUnits="userSpaceOnUse">
          {Array.from({ length: 203 }, (_, i) => (
            <circle
              key={i}
              cx={(i * 41.75) % 163}
              cy={(i * i * 7.12) % 23}
              r={i % 6 ? 0.8 : 1.4}
              opacity={((i % 8) + 2) / 13}
              fill={['#1d5cc4', '#88bafa', '#6f9edb', '#ccdcfa', '#ffd689', '#407dda'][i % 6]}
            />
          ))}
        </pattern>
        <g id="bank">
          <path fill="#102963" d="M0 133Q175 208 570 200V255H0Z" />
          <path fill="url(#crowd)" d="M0 142Q175 211 570 202V255H0Z" />
          {[0, 22, 46].map((y) => (
            <g key={y} transform={'translate(0 ' + y + ')'}>
              <path d="M0 133Q186 206 570 200" fill="none" stroke="#0a2260" strokeWidth="8" />
              <path
                d="M0 130Q186 204 570 198"
                fill="none"
                stroke="#7eb3ff"
                opacity=".65"
                strokeWidth="2"
              />
            </g>
          ))}
          <path fill="#07194d" d="M0 99Q143 188 532 191Q183 179 0 130Z" />
          <path d="M0 101Q152 190 540 191" fill="none" stroke="#5e9aff" strokeWidth="3" />
          <path
            d="M0 124Q157 185 470 190"
            fill="none"
            stroke="#98bdff"
            strokeDasharray="5 6"
            strokeWidth="3"
          />
          <path d="M13 142L44 35H50L34 151Z" fill="#314f89" />
          <ellipse cx="52" cy="52" rx="151" ry="132" fill="url(#glow)" />
          <path d="M23 36L325 177L92 239Z" fill="#91c6ff" opacity=".08" />
          <g transform="translate(11 19) rotate(19)">
            {Array.from({ length: 4 }, (_, y) => (
              <g key={y}>
                {Array.from({ length: 14 }, (_, x) => (
                  <rect
                    key={x}
                    x={x * 6}
                    y={y * 5.5}
                    width="5"
                    height="4.6"
                    fill="#f5fbff"
                    rx="1"
                  />
                ))}
              </g>
            ))}
          </g>
        </g>
      </defs>
      <use href="#bank" />
      <use href="#bank" transform="translate(1140 0) scale(-1 1)" />
      <ellipse cx="570" cy="287" rx="576" ry="53" fill="url(#field)" />
    </svg>
  )
})
export function Flag({ team }: { team: number }) {
  return (
    <svg className="flag" viewBox="0 0 90 60" aria-hidden="true">
      {!team ? (
        <>
          <path fill="#ff9933" d="M0 0h90v22H0z" />
          <path fill="white" d="M0 20h90v20H0z" />
          <path fill="#159244" d="M0 40h90v20H0z" />
          <circle cx="45" cy="30" r="8.6" stroke="#173d98" fill="none" />
          {Array.from({ length: 12 }, (_, n) => (
            <path
              key={n}
              d="M45 21v18"
              stroke="#173d98"
              strokeWidth=".65"
              transform={'rotate(' + n * 15 + ' 45 30)'}
            />
          ))}
          <circle cx="45" cy="30" r="2" fill="#173d98" />
        </>
      ) : (
        <>
          <path fill="#08247c" d="M0 0h90v60H0z" />
          <path stroke="white" strokeWidth="6" d="M0 0l42 28M42 0L0 28" />
          <path stroke="#e42342" strokeWidth="2.4" d="M0 0l42 28M42 0L0 28" />
          <path stroke="white" strokeWidth="10" d="M0 14h42M21 0v28" />
          <path stroke="#e42342" strokeWidth="6" d="M0 14h42M21 0v28" />
          {[
            [21, 44, 9],
            [67, 9, 5],
            [55, 25, 5],
            [79, 20, 5],
            [67, 48, 5],
            [73, 32, 3],
          ].map(([x, y, s]) => (
            <polygon
              key={x + '-' + y}
              transform={`translate(${x} ${y}) scale(${s / 10})`}
              points="0,-10 2,-4 8,-6 4,-1 10,2 4,3 5,9 0,5 -5,9 -4,3 -10,2 -4,-1 -8,-6 -2,-4"
              fill="white"
            />
          ))}
        </>
      )}
    </svg>
  )
}
export function Banner({ game: g, status, last }: { game: Game; status: string; last?: Ball }) {
  const i = current(g),
    first = g.innings[0],
    chase = g.innings.length === 2,
    need = first.runs + 1 - i.runs
  const [event, setEvent] = useState('')
  useEffect(() => {
    if (
      !last ||
      status !== 'Live' ||
      (!last.isWicket && last.runs < 4) ||
      Date.now() - last.timestamp > 2000
    )
      return
    setEvent(last.outcome)
    const id = setTimeout(() => setEvent(''), 1500)
    return () => {
      clearTimeout(id)
      setEvent('')
    }
  }, [last?.seq, status])
  const banner = useRef<HTMLElement>(null)
  const [compact, setCompact] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) =>
      setCompact(entry.boundingClientRect.bottom < 0),
    )
    observer.observe(banner.current!)
    return () => observer.disconnect()
  }, [])
  return (
    <>
      {compact && (
        <div className="compact">
          <div className="wrap">
            <span className={'status ' + (status === 'Live' ? '' : 'paused')}>
              <i />
              {status}
            </span>
            <b>
              {teams[i.team]} {i.runs}/{i.wickets} ({overs(i.legalBalls)})
            </b>
            <span>
              {chase && !i.done
                ? 'Need ' + need + ' off ' + (30 - i.legalBalls)
                : 'CRR ' + rate(i.runs, i.legalBalls).toFixed(2)}
            </span>
          </div>
        </div>
      )}
      <section ref={banner} className="banner" aria-label="Live match score">
        <Stadium />
        <div className="banner-meta">
          <span className={'status ' + (status !== 'Live' ? 'paused' : '')}>
            <i />
            {status}
          </span>
          <span>5 overs</span>
          <i /> <span>Simulated match</span>
        </div>
        <h1 className="sr-only">India vs Australia</h1>
        <div className="teams">
          {[0, 1].map((t) => {
            const a = g.innings.find((k) => k.team === t)
            return (
              <div key={t} className={'team t' + t}>
                <Flag team={t} />
                <div>
                  <div className="team-name">
                    {teams[t]}{' '}
                    {a === i && !a.done && (
                      <span role="img" aria-label="Batting" className="bat-icon" />
                    )}
                  </div>
                  {a ? (
                    <div className="score">
                      <b key={a.runs + '-' + a.wickets}>
                        {a.runs}/{a.wickets}
                      </b>
                      <span>({overs(a.legalBalls)})</span>
                    </div>
                  ) : (
                    <div className="yet">Yet to bat</div>
                  )}
                </div>
              </div>
            )
          })}
          <div className="versus">
            {event ? (
              <span key={last?.seq} className={'big-event c' + event}>
                {event}
              </span>
            ) : (
              'vs'
            )}
          </div>
        </div>
        <p className="sr-only" role="status" aria-atomic="true">
          {teams[i.team]} {i.runs} for {i.wickets} after {overs(i.legalBalls)} overs. {g.result}
        </p>
        <div className="situation">
          {g.result ||
            (chase
              ? teams[i.team] +
                ' need ' +
                need +
                ' run' +
                (need !== 1 ? 's' : '') +
                ' from ' +
                (30 - i.legalBalls) +
                (i.legalBalls === 29 ? ' ball' : ' balls')
              : first.done
                ? teams[1 - first.team] + ' need ' + (i.runs + 1) + ' to win'
                : i.legalBalls > 5
                  ? 'Partnership · ' + i.partnership + (i.partnership === 1 ? ' run' : ' runs')
                  : teams[i.team] + ' batting first')}
        </div>
        <div className="rates">
          <span>
            CRR <b>{rate(i.runs, i.legalBalls).toFixed(2)}</b>
          </span>
          {chase && !g.result ? (
            <>
              <span>
                RRR <b>{rate(need, 30 - i.legalBalls).toFixed(2)}</b>
              </span>
              <span>
                Target <b>{first.runs + 1}</b>
              </span>
            </>
          ) : (
            <span>
              Innings <b>{g.innings.length}/2</b>
            </span>
          )}
        </div>
      </section>
    </>
  )
}
function Chip({ value }: { value?: Outcome }) {
  const description =
    value === '0'
      ? 'Dot ball'
      : value === 'Wd'
        ? 'Wide'
        : value === 'Nb'
          ? 'No-ball'
          : value === 'W'
            ? 'Wicket'
            : value
              ? value + (value === '1' ? ' run' : ' runs')
              : 'To come'
  return (
    <span className={'chip c' + value} aria-label={description} role="img" title={description}>
      {value === '0' ? '•' : value}
    </span>
  )
}
function Figures({
  i,
  full = false,
  balls,
  replay,
}: {
  i: Innings
  full?: boolean
  balls: Ball[]
  replay: (seq: number) => void
}) {
  const [selection, setSelection] = useState<PlayerSelection | null>(null)
  const details = (name: string, bowling: boolean) => (
    <button
      className="player-button"
      onClick={() => setSelection({ name, bowling, deliveries: balls })}
    >
      {name}
    </button>
  )
  const bowl = i.bowl[Math.max(0, i.totals.length - 1)]
  const batters = full
    ? i.bat.filter((p, k) => p.balls || [i.striker, i.other].includes(k))
    : [i.bat[i.striker], i.bat[i.other]]
  return (
    <div className="figures">
      {selection && (
        <Player selection={selection} close={() => setSelection(null)} replay={replay} />
      )}
      <table>
        <thead>
          <tr>
            <th>Batting</th>
            <th>R</th>
            <th>B</th>
            <th>4s</th>
            <th>6s</th>
            <th>SR</th>
          </tr>
        </thead>
        <tbody>
          {batters.map((p) => (
            <tr key={p.name}>
              <th>
                {details(p.name, false)}
                {!i.done && p === i.bat[i.striker] && (
                  <span role="img" className="striker" aria-label="On strike">
                    {' '}
                    *
                  </span>
                )}
                {(full || i.done) && p.out && <small>{p.out}</small>}
                {full && i.done && !p.out && <small>not out</small>}
              </th>
              <td>{p.runs}</td>
              <td>{p.balls}</td>
              <td>{p.fours}</td>
              <td>{p.sixes}</td>
              <td>{rate(p.runs, p.balls, 100).toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table>
        <thead>
          <tr>
            <th>Bowling</th>
            <th>O</th>
            <th>R</th>
            <th>W</th>
            <th>Econ</th>
          </tr>
        </thead>
        <tbody>
          {(full ? i.bowl.filter((p) => p.balls || p.runs) : [bowl]).map((p) => (
            <tr key={p.name}>
              <th>{details(p.name, true)}</th>
              <td>{overs(p.balls)}</td>
              <td>{p.runs}</td>
              <td>{p.wickets}</td>
              <td>{rate(p.runs, p.balls).toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
export function Feed({
  snapshot: { game, balls },
  onReplay,
  live,
}: {
  snapshot: Snapshot
  live: boolean
  onReplay: (n: number) => void
}) {
  const i = current(game),
    list = balls.filter((b) => b.innings === game.innings.length && b.over === i.totals.length)
  const [filter, setFilter] = useState('All balls')
  const last = balls.at(-1)
  const total = i.totals.at(-1) || 0
  const visible = balls
    .filter((b) => filter === 'All balls' || (filter === 'Wickets' ? b.isWicket : b.runs >= 4))
    .reverse()
  return (
    <>
      <section className="panel">
        <div className="this-over">
          <strong>{i.freeHit ? <span className="free-hit">Free hit</span> : 'This over'}</strong>
          <div className="chips">
            {list.map((b) => (
              <Chip value={b.outcome} key={b.seq} />
            ))}
            {Array.from({ length: 6 - list.filter((b) => b.isLegal).length }, (_, j) => (
              <Chip key={'future' + j} />
            ))}
          </div>
          <span>
            {total} {total === 1 ? 'run' : 'runs'}
          </span>
        </div>
        {last && (
          <button className="latest" onClick={() => onReplay(last.seq)} title="Replay latest ball">
            <span>#{last.seq}</span>
            <span>{last.commentary}</span>
            <PlayCircle size={16} />
          </button>
        )}
        <Figures i={i} balls={balls} replay={onReplay} />
      </section>
      <section className="panel feed" tabIndex={0} aria-label="Ball by ball">
        <div className="panel-title">
          <h2>
            <Radio />
            Ball by ball
          </h2>
          <div className="feed-tools">
            <AudioFeed ball={balls.at(-1)} live={live} />
            <label>
              <select
                aria-label="Filter deliveries"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option>All balls</option>
                <option>Boundaries</option>
                <option>Wickets</option>
              </select>
              <ChevronDown size={14} />
            </label>
          </div>
        </div>
        {visible.map((b, k) => (
          <Fragment key={b.seq}>
            {visible[k - 1]?.innings !== b.innings && (
              <div className="feed-innings">
                <span>
                  <Flag team={game.innings[b.innings - 1].team} />
                  {teams[game.innings[b.innings - 1].team]} · Innings {b.innings}
                </span>
                <span>Match {b.cycle}</span>
              </div>
            )}
            <Delivery b={b} onReplay={onReplay} />
          </Fragment>
        ))}
        {!visible.length && <p className="empty">No {filter.toLowerCase()} in this match yet.</p>}
      </section>
    </>
  )
}
function Delivery({ b, onReplay }: { b: Ball; onReplay: (n: number) => void }) {
  return (
    <article className="delivery">
      <time>
        {b.over - 1}.{b.ball}
      </time>
      <Chip value={b.outcome} />
      <div>
        <strong>
          {b.bowler.split(' ').at(-1)} to {b.batter.split(' ').at(-1)}
          <span className="ball-id">#{b.seq}</span>
        </strong>
        <p>{b.commentary}</p>
      </div>
      <button
        className="review-ball"
        onClick={() => onReplay(b.seq)}
        aria-label={'Replay ball ' + b.seq + ' · ' + b.score.runs + '/' + b.score.wickets}
        title="Replay this delivery"
      >
        <PlayCircle size={15} />
        {b.score.runs}/{b.score.wickets}
      </button>
    </article>
  )
}
export function Scorecard({
  game,
  summary,
  balls,
  replay,
}: Snapshot & { replay: (seq: number) => void }) {
  return (
    <>
      {summary && (
        <section className="panel highlights">
          <h2>
            <Sparkles />
            {summary.cycle === game.cycle ? 'Innings highlights' : 'Previous match highlights'}
          </h2>
          <p>
            {teams[summary.team]} batting · {summary.title}
          </p>
          <ol>
            {summary.highlights.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ol>
        </section>
      )}
      {game.innings.map((i, innings) => (
        <section key={i.team} className="panel">
          <div className="panel-title">
            <h2>
              <Flag team={i.team} />
              {teams[i.team]}
            </h2>
            <strong>
              {i.runs}/{i.wickets} ({overs(i.legalBalls)})
            </strong>
          </div>
          <Figures i={i} full balls={balls} replay={replay} />
          <div className="extras">
            Extras <b>{i.extras}</b> ·{' '}
            {balls.filter((b) => b.innings === innings + 1 && b.outcome === 'Wd').length} wides ·{' '}
            {balls.filter((b) => b.innings === innings + 1 && b.outcome === 'Nb').length} no-balls
          </div>
          {i.wickets > 0 && (
            <div className="fall">
              <h3>Fall of wickets</h3>
              {balls
                .filter((b) => b.innings === innings + 1 && b.isWicket)
                .map((b) => (
                  <button key={b.seq} onClick={() => replay(b.seq)}>
                    <span className="chip cW">W</span>
                    <strong>
                      {b.score.runs}/{b.score.wickets}
                    </strong>
                    {b.batter}
                    <span>{b.score.overs} ov</span>
                    <PlayCircle size={17} />
                  </button>
                ))}
            </div>
          )}
          <div className="panel-title">
            <h2>
              <ChartNoAxesColumn />
              Runs per over
            </h2>
          </div>
          <div className="bars">
            {i.totals.map((n, k) => (
              <div key={k}>
                <b>{n}</b>
                <i style={{ height: 4 + (70 * n) / Math.max(...i.totals, 1) }} />
                Over {k + 1}
              </div>
            ))}
          </div>
        </section>
      ))}
    </>
  )
}
export function Leaderboard({
  ranks,
  user,
  allTime,
}: {
  ranks: Rank[]
  user: User | null
  allTime: boolean
}) {
  return (
    <section className="panel board">
      <div className="panel-title">
        <h2>
          <Trophy />
          Leaderboard
        </h2>
        <span>{allTime ? 'All matches' : 'Current match'}</span>
      </div>
      {ranks.length ? (
        <table>
          <thead>
            <tr>
              <th>Fan</th>
              <th>Correct</th>
              <th>Accuracy</th>
              <th>Pts</th>
            </tr>
          </thead>
          <tbody>
            {ranks.map((r, n) =>
              n < 10 || user?.id === r.id ? (
                <tr key={r.id} className={user?.id === r.id ? 'mine' : ''}>
                  <th>
                    {n + 1}. {r.name}
                    {user?.id === r.id ? ' (you)' : ''}
                  </th>
                  <td>
                    {r.correct}/{r.total}
                  </td>
                  <td>{Math.round((100 * r.correct) / r.total)}%</td>
                  <td>{r.points}</td>
                </tr>
              ) : null,
            )}
          </tbody>
        </table>
      ) : (
        <div className="empty">
          <Activity />
          <h3>Be first on the board</h3>Predict an over to earn your first points. Rankings appear
          when the over ends.
        </div>
      )}
    </section>
  )
}

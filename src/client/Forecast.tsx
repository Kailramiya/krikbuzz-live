import { useMemo } from 'react'
import { Gauge } from 'lucide-react'
import { current, teams, type Game } from '../shared/cricket'
import { forecast } from '../shared/analysis'

const pct = (v: number) => (v < 0.5 ? '<1%' : v > 99.5 ? '>99%' : Math.round(v) + '%')
export function Forecast({ game: g }: { game: Game }) {
  const i = current(g)
  const values = useMemo(
    () => (i.done ? null : forecast(g)),
    [i.team, i.done, i.legalBalls, i.runs, i.wickets, i.freeHit, g.innings[0].runs],
  )
  if (!values) return null
  const { wins, draws, defends, median, low, high } = values
  return (
    <section className="panel forecast">
      <div className="panel-title">
        <h2>
          <Gauge />
          {g.innings.length === 2 ? 'Chase chances' : 'Projected score'}
        </h2>
        <span>Simulation</span>
      </div>
      {g.innings.length === 2 ? (
        <div className="odds">
          <div className="odds-labels">
            <div>
              {teams[i.team]} <b>{pct(wins)}</b>
            </div>
            <span>Tie {pct(draws)}</span>
            <div>
              {teams[1 - i.team]} <b>{pct(defends)}</b>
            </div>
          </div>
          <div className="odds-meter" aria-hidden="true">
            <span className={'team' + i.team} style={{ width: wins + '%' }} />
            <span style={{ width: draws + '%' }} />
            <span className={'team' + (1 - i.team)} style={{ width: defends + '%' }} />
          </div>
        </div>
      ) : (
        <div className="projection">
          <b>{median}</b>
          <span>
            Median total for {teams[i.team]}
            <br />
            <strong>
              {low}–{high} runs
            </strong>{' '}
            in the middle 80% of trials
          </span>
        </div>
      )}
      <details>
        <summary>How is this estimated?</summary>
        <p>
          2,000 simulated finishes start from the selected ball. Each uses the demo’s run, extra and
          wicket frequencies. The model treats both teams equally. Real match results can differ.
        </p>
      </details>
    </section>
  )
}

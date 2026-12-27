import { useEffect, useRef } from 'react'
import { X, PlayCircle } from 'lucide-react'
import { overs, rate, type Ball } from '../shared/cricket'

export type PlayerSelection = { name: string; bowling: boolean; deliveries: Ball[] }
export function Player({
  selection,
  close,
  replay,
}: {
  selection: PlayerSelection
  close: () => void
  replay: (seq: number) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  const { name, bowling, deliveries } = selection
  const relevant = deliveries.filter((b) => (bowling ? b.bowler === name : b.batter === name))
  const legal = relevant.filter((b) => b.isLegal)
  const runs = relevant.reduce((sum, b) => sum + b.runs + (bowling ? b.extras : 0), 0)
  const opponents = Array.from(new Set(relevant.map((b) => (bowling ? b.batter : b.bowler))))
  const stats = bowling
    ? [
        [overs(legal.length), 'Overs'],
        [runs, 'Runs'],
        [relevant.filter((b) => b.isWicket).length, 'Wickets'],
        [rate(runs, legal.length).toFixed(2), 'Econ'],
      ]
    : [
        [runs, 'Runs'],
        [legal.length, 'Balls'],
        [rate(runs, legal.length, 100).toFixed(2), 'SR'],
        [legal.filter((b) => b.runs >= 4).length, 'Boundaries'],
      ]
  return (
    <dialog
      ref={dialog}
      className="player"
      aria-labelledby="player-name"
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <div>
        <div className="player-name">
          <button className="close" onClick={close} aria-label="Close">
            <X />
          </button>
          <span>
            {bowling ? 'Bowling' : 'Batting'} · Through delivery #{deliveries.at(-1)?.seq}
          </span>
          <h2 id="player-name">{name}</h2>
        </div>
        <div className="statline">
          {stats.map(([value, label]) => (
            <div key={label}>
              <b>{value}</b>
              <span>{label}</span>
            </div>
          ))}
        </div>
        <div className="matchup">
          {opponents.length > 0 ? (
            <>
              <h3>{bowling ? 'Against batters' : 'Against bowlers'}</h3>
              {opponents.map((opponent) => {
                const group = relevant.filter((b) =>
                  bowling ? b.batter === opponent : b.bowler === opponent,
                )
                const total = group.reduce((s, b) => s + b.runs + (bowling ? b.extras : 0), 0)
                return (
                  <div className="matchup-row" key={opponent}>
                    <strong>{opponent}</strong>
                    <span>
                      {total} off {group.filter((b) => b.isLegal).length}
                    </span>
                    <div className="chips">
                      {group.map((b) => (
                        <button
                          key={b.seq}
                          title={b.commentary}
                          aria-label={'Replay ' + b.outcome + ' on delivery ' + b.seq}
                          onClick={() => {
                            close()
                            replay(b.seq)
                          }}
                        >
                          <span className={'chip c' + b.outcome}>
                            {b.outcome === '0' ? '•' : b.outcome}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })}
              <p>
                <PlayCircle size={16} />
                Select a ball to open its replay.
              </p>
            </>
          ) : (
            <p>No deliveries yet for this player.</p>
          )}
        </div>
      </div>
    </dialog>
  )
}

import { roll, current, type Ball, type Game, fresh, deliver } from './cricket'

export function replay(balls: Ball[], seq: number): Game {
  const g = fresh(balls[0].cycle, balls[0].seq - 1)
  for (const b of balls) {
    if (b.seq > seq) break
    deliver(g, b.outcome, b.timestamp)
  }
  return g
}
export function recap(balls: Ball[]) {
  const runs = balls.reduce((sum, b) => sum + b.runs + b.extras, 0)
  const wickets = balls.filter((b) => b.isWicket).length
  const boundaries = balls.filter((b) => b.runs >= 4).length
  const featured =
    balls.find((b) => b.isWicket) ??
    balls.find((b) => b.runs === 6) ??
    balls.find((b) => b.runs === 4) ??
    balls[0]
  return { runs, wickets, boundaries, featured: featured?.seq, count: balls.length }
}
export type Recap = ReturnType<typeof recap>

// Independent paths use the demo's outcome distribution, never the live generator.
export function forecast(g: Game) {
  const innings = current(g)
  const chasing = g.innings.length === 2
  const trial = roll(31052026)
  let wins = 0,
    draws = 0
  const scores: number[] = []
  for (let run = 0; run < 2000; run++) {
    let total = innings.runs,
      wickets = innings.wickets,
      legal = innings.legalBalls,
      free = innings.freeHit
    while (legal < 30 && wickets < 10 && (!chasing || total <= g.innings[0].runs)) {
      const outcome = trial()
      if (outcome === 'Wd' || outcome === 'Nb') {
        total++
        if (outcome === 'Nb') free = true
        continue
      }
      if (outcome === 'W') {
        if (!free) wickets++
      } else total += Number(outcome)
      legal++
      free = false
    }
    if (chasing) {
      if (total > g.innings[0].runs) wins++
      if (total === g.innings[0].runs) draws++
    } else scores.push(total)
  }
  scores.sort((a, b) => a - b)
  return {
    wins: wins / 20,
    draws: draws / 20,
    defends: (2000 - wins - draws) / 20,
    low: scores[200],
    median: scores[1000],
    high: scores[1799],
  }
}

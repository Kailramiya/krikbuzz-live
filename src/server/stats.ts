import { current, teams, overs, rate, type Game, type Ball } from '../shared/cricket'

// Team references switch sides for bowling questions. An innings reference
// always refers to the same period of play.
export function scope(g: Game, q: string, bowling = false) {
  const india = /\bindia(?:n)?\b/.test(q),
    australia = /\baustralia(?:n)?\b/.test(q)
  const team = india === australia ? null : india ? 0 : 1
  const innings = /\b(?:(?:first|1st) innings|innings 1)\b/.test(q)
    ? 1
    : /\b(?:(?:second|2nd) innings|innings 2)\b/.test(q)
      ? 2
      : /\b(?:this|current) innings\b/.test(q)
        ? g.innings.length
        : null
  return {
    specific: team !== null || innings !== null,
    selected: g.innings.filter(
      (a, k) =>
        (innings === null || k + 1 === innings) &&
        (team === null || a.team === (bowling ? 1 - team : team)),
    ),
  }
}

export function periodStats(
  g: Game,
  q: string,
  balls: Ball[],
  unavailable: string,
): string | undefined {
  const { specific, selected } = scope(g, q)
  const innings = specific ? selected[0] : current(g)
  const bowling = scope(g, q, true).selected
  if (/\b(?:economy|economical|economic)\b/.test(q)) {
    const eligible = bowling.flatMap((i) => i.bowl).filter((b) => b.balls > 0)
    const named = eligible.filter((b) =>
      b.name
        .toLowerCase()
        .split(' ')
        .some((n) => q.split(/[^a-z]+/).includes(n)),
    )
    if (!named.length && !/best|most economical|most economic|lowest|tightest/.test(q))
      return unavailable
    const candidates = named.length ? named : eligible
    if (!candidates.length || named.length > 1) return unavailable
    const min = Math.min(...candidates.map((b) => b.runs / b.balls))
    const best = candidates.filter((b) => b.runs / b.balls === min)
    return (
      (named.length ? 'Economy' : 'Lowest economy so far') +
      ' — ' +
      best
        .map(
          (b) =>
            b.name +
            ' (' +
            rate(b.runs, b.balls).toFixed(2) +
            ' runs per over from ' +
            b.balls +
            ' legal ' +
            (b.balls === 1 ? 'ball' : 'balls') +
            ')',
        )
        .join(' and ') +
      '.'
    )
  }
  if (
    /highest[- ]scoring over|best over|most expensive over|which over.*(?:most|highest) runs/.test(
      q,
    )
  ) {
    const results = selected.flatMap((i) =>
      i.totals.map((n, k) => ({
        n,
        label:
          teams[i.team] +
          ' over ' +
          (k + 1) +
          (i.legalBalls < (k + 1) * 6 && !i.done ? ' (in progress)' : ''),
      })),
    )
    if (!results.length) return unavailable
    const max = Math.max(...results.map((r) => r.n))
    return (
      results
        .filter((r) => r.n === max)
        .map((r) => r.label)
        .join(' and ') +
      ' — ' +
      max +
      (max === 1 ? ' run.' : ' runs.')
    )
  }
  const last = q.match(/\b(?:last|past|previous) (\d+|six|ten|five) (?:legal )?balls?\b/)
  if (last) {
    const n = Number(last[1]) || ({ six: 6, five: 5, ten: 10 } as Record<string, number>)[last[1]]
    if (!innings || !n || n > innings.legalBalls || !/runs?|wickets?|happened|score/.test(q))
      return unavailable
    const all = balls.filter((b) => b.innings === g.innings.indexOf(innings) + 1)
    const after = innings.legalBalls - n
    const window = all.filter(
      (b) => b.score.legalBalls > after || (!b.isLegal && b.score.legalBalls === after),
    )
    const runs = window.reduce((sum, b) => sum + b.runs + b.extras, 0),
      wickets = window.filter((b) => b.isWicket).length
    return (
      teams[innings.team] +
      ' in the last ' +
      n +
      ' legal ' +
      (n === 1 ? 'ball' : 'balls') +
      ' including extras — ' +
      runs +
      ' run' +
      (runs === 1 ? '' : 's') +
      ', ' +
      wickets +
      ' wicket' +
      (wickets === 1 ? '' : 's') +
      '.'
    )
  }
  if (!specific) return
  const team = /\bindia\b/.test(q) ? 'India' : /\baustralia\b/.test(q) ? 'Australia' : null
  if (
    /\b(?:most|top|highest|best|leading|by|who|individual|target|chase|partnership|needed|required|remaining|left|strike|extras|sixes|fours)\b/.test(
      q,
    )
  )
    return
  if (/\bwickets?\b/.test(q) && /lose|lost|fallen|down|fall/.test(q)) {
    if (!innings) return unavailable
    return (
      teams[innings.team] +
      ' lost ' +
      innings.wickets +
      ' wicket' +
      (innings.wickets === 1 ? '' : 's') +
      '.'
    )
  }
  if (/\b(?:took|taken|take)\b/.test(q) && /wickets?/.test(q) && team) {
    if (!bowling.length) return unavailable
    return (
      team + ' took ' + bowling[0].wickets + ' wicket' + (bowling[0].wickets === 1 ? '' : 's') + '.'
    )
  }
  if (/\b(?:over|overs|wickets?|balls?|rate|batter|player)\b/.test(q)) return
  if (/\b(?:score|total|scored|how many runs)\b/.test(q)) {
    // Avoid answering an individual run question with the team total.
    if (
      g.innings.some((i) =>
        i.bat.some((b) =>
          b.name
            .toLowerCase()
            .split(' ')
            .some((n) => q.split(/[^a-z]+/).includes(n)),
        ),
      )
    )
      return
    if (!innings)
      return team && !g.innings.some((i) => teams[i.team] === team)
        ? team + ' are yet to bat.'
        : unavailable
    return (
      teams[innings.team] +
      ' ' +
      innings.runs +
      '/' +
      innings.wickets +
      ' in ' +
      overs(innings.legalBalls) +
      ' overs.'
    )
  }
}

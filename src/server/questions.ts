import { squads, teams, type Ball, type Game } from '../shared/cricket'
import { replay } from '../shared/analysis'

import type { AskContext as Context, MatchReply } from '../shared/cricket'
export type Archive = (seq: number) => Ball[]
const players = squads.flat()
export function message(answer: string, g: Game): MatchReply {
  return { answer, asOf: g.seq, cycle: g.cycle, kind: 'message' }
}

function named(q: string) {
  const words = q.toLowerCase().split(/[^a-z]+/)
  const full = players.filter((p) => q.toLowerCase().includes(p.toLowerCase()))
  if (full.length) return full
  return players.filter((p) =>
    p
      .toLowerCase()
      .split(' ')
      .some((w) => words.includes(w)),
  )
}
export function subject(answer: string) {
  const names = players.filter((p) => answer.includes(p))
  return names.length === 1 ? names[0] : undefined
}
function delivery(b: Ball): MatchReply {
  const team = teams[(b.cycle + b.innings - 2) % 2]
  const outcome = b.isWicket
    ? 'bowled for ' + b.batterRuns
    : b.outcome === 'Wd'
      ? 'wide, one extra'
      : b.outcome === 'Nb'
        ? 'no-ball, one extra'
        : b.runs === 0
          ? 'dot ball'
          : b.runs === 1
            ? 'one run'
            : b.runs + ' runs'
  const answer =
    'Ball #' +
    b.seq +
    ', ' +
    (b.innings === 1 ? 'first' : 'second') +
    ' innings. ' +
    b.bowler +
    ' to ' +
    b.batter +
    ' — ' +
    outcome +
    '. ' +
    team +
    ' ' +
    b.score.runs +
    '/' +
    b.score.wickets +
    ' after ' +
    b.score.overs +
    ' overs.'
  return {
    answer,
    asOf: b.seq,
    cycle: b.cycle,
    player: b.batter,
    replaySeq: b.seq,
    kind: 'delivery',
  }
}
function dismissal(player: string, g: Game, balls: Ball[]): MatchReply {
  const innings = g.innings.find((i) => i.bat.some((p) => p.name === player))
  const batter = innings?.bat.find((p) => p.name === player)
  if (!innings || !batter)
    return {
      asOf: g.seq,
      cycle: g.cycle,
      player,
      kind: 'stat',
      answer: player + '’s team has not batted yet.',
    }
  const wicket = balls.find((b) => b.isWicket && b.batter === player)
  const stat = { asOf: g.seq, cycle: g.cycle, player, kind: 'stat' as const }
  if (wicket)
    return {
      ...stat,
      replaySeq: wicket.seq,
      answer:
        wicket.bowler +
        ' bowled ' +
        player +
        ' for ' +
        wicket.batterRuns +
        ' on ball #' +
        wicket.seq +
        '. ' +
        teams[innings.team] +
        ' were ' +
        wicket.score.runs +
        '/' +
        wicket.score.wickets +
        ' after ' +
        wicket.score.overs +
        ' overs.',
    }
  const entered =
    batter.balls > 0 || [innings.striker, innings.other].includes(innings.bat.indexOf(batter))
  if (!entered)
    return { ...stat, answer: player + (innings.done ? ' did not bat.' : ' has not batted yet.') }
  const figures =
    batter.runs + ' not out off ' + batter.balls + (batter.balls === 1 ? ' ball.' : ' balls.')
  if (innings.done)
    return {
      ...stat,
      answer: 'No one dismissed ' + player + '. He finished on ' + figures,
      replaySeq: balls.findLast((b) => b.innings === g.innings.indexOf(innings) + 1)?.seq,
    }
  return { ...stat, answer: player + ' is still batting, ' + figures }
}

// Look up specific entities before intent classification. A classifier must
// never substitute the leading bowler for a named dismissal or turn a global
// delivery sequence into the number of balls left in the current innings.
export function reference(
  q: string,
  g: Game,
  balls: Ball[],
  archive: Archive,
  context?: Context,
): MatchReply | undefined {
  if (/^(hi+|hey+|hello|namaste|नमस्ते|help)( there)?[\s!?.]*$/.test(q))
    return message(
      'Hi! Ask me about a player, a wicket or a delivery. Try “What happened on ball #' +
        g.seq +
        '?”',
      g,
    )
  if (/^(thanks|thank you|ok|okay)[\s!?.]*$/.test(q))
    return message('Any time! What else would you like to know about the match?', g)

  const dismissalQuery =
    /\b(?:dismissed|dismissal|got .+ out|got out|out|bowled by|wicket of|who (?:took|got|claimed|picked up) .+wicket|who bowled)\b/.test(
      q,
    ) && !/\b(?:last|latest|most|how many|over|overs|all out)\b/.test(q)
  const names = named(q)
  const pronoun = /\b(?:him|his|he)\b/.test(q)
  const player =
    names.length === 1
      ? names[0]
      : pronoun && !names.length && players.includes(context?.player || '')
        ? context!.player
        : undefined
  const refs = [
    ...q.matchAll(
      /(?:\b(?:ball|delivery|sequence|seq)\s*(?:(?:number|no\.?|id)\s*)?[:#]?\s*|#\s*)(-?\d+(?:\.\d+)?)\b/g,
    ),
  ]
  const missing = () =>
    message(
      'I can’t find that delivery. Enter a recorded ball number from #1 to #' + g.seq + '.',
      g,
    )
  if (refs.length > 1) return message('Please ask about one ball number at a time.', g)
  if (refs.length) {
    const text = refs[0][1]
    let b: Ball | undefined
    if (text.includes('.')) {
      const [over, ball] = text.split('.').map(Number)
      b = balls.find(
        (b) =>
          b.innings === g.innings.length && b.over === over + 1 && b.ball === ball && b.isLegal,
      )
      if (!b) return message('That legal delivery is not recorded in this innings.', g)
    } else {
      const seq = Number(text)
      if (!Number.isSafeInteger(seq) || seq < 1 || seq > g.seq) return missing()
      b = balls.find((b) => b.seq === seq)
      if (!b) b = archive(seq).find((b) => b.seq === seq)
      if (!b) return missing()
    }
    return delivery(b)
  }
  if (/\b(?:that|same) (?:ball|delivery)\b/.test(q)) {
    if (!context) return message('Which ball number should I look up?', g)
    const b = archive(context.asOf).find((b) => b.seq === context.asOf)
    return b ? delivery(b) : missing()
  }
  if (/\b(?:ball|delivery)\s*(?:number|no\.|#|id)\s*/.test(q)) return missing()
  const bowlerQuery =
    /\b(?:who|whom|which (?:batter|batsman)s?) (?:did|has|had) .+ (?:dismiss(?:ed)?|bowl(?:ed)?|get out)|\b(?:how many|whose) wickets? (?:did|has)|\bwickets? (?:taken )?by\b/.test(
      q,
    )
  if (!dismissalQuery && !bowlerQuery) return
  if (!player) {
    if (/who (?:was |got )?(?:out|dismissed)[?.!]*$/.test(q) && !pronoun && !names.length) return
    if (bowlerQuery)
      return message('Which bowler do you mean? Please give the full name from the scorecard.', g)
    return message('Which batter do you mean? Please give the full name from the scorecard.', g)
  }
  if (
    context?.player === player &&
    !/\b(?:current|this match|live)\b/.test(q) &&
    context.asOf < (balls[0]?.seq || 0)
  ) {
    const earlier = archive(context.asOf)
    if (!earlier.length) return missing()
    balls = earlier
    g = replay(earlier, earlier.at(-1)!.seq)
  }
  if (bowlerQuery) {
    const deliveries = balls.filter((b) => b.bowler === player)
    const wickets = deliveries.filter((b) => b.isWicket)
    const answer = !deliveries.length
      ? player + ' has not bowled in this match.'
      : !wickets.length
        ? player + ' has taken no wickets.'
        : player +
          ' dismissed ' +
          wickets.map((w) => w.batter + ' for ' + w.batterRuns).join(', ') +
          ' (' +
          wickets.length +
          (wickets.length === 1 ? ' wicket).' : ' wickets).')
    return {
      answer,
      player,
      asOf: g.seq,
      cycle: g.cycle,
      kind: 'stat',
      replaySeq: wickets.at(-1)?.seq,
    }
  }
  return dismissal(player, g, balls)
}

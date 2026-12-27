export const teams = ['India', 'Australia']
export const squads = [
  [
    'Rohit Sharma',
    'Shubman Gill',
    'Virat Kohli',
    'Suryakumar Yadav',
    'Rishabh Pant',
    'Hardik Pandya',
    'Ravindra Jadeja',
    'Axar Patel',
    'Kuldeep Yadav',
    'Jasprit Bumrah',
    'Arshdeep Singh',
  ],
  [
    'Travis Head',
    'David Warner',
    'Mitchell Marsh',
    'Glenn Maxwell',
    'Steve Smith',
    'Josh Inglis',
    'Marcus Stoinis',
    'Pat Cummins',
    'Adam Zampa',
    'Mitchell Starc',
    'Josh Hazlewood',
  ],
]
export const buckets = ['0-5', '6-10', '11+'] as const
export type Bucket = (typeof buckets)[number]
export function reward(bucket: Bucket, runs: number) {
  const diff = Math.abs(buckets.indexOf(bucket) - (runs < 6 ? 0 : runs <= 10 ? 1 : 2))
  return [10, 3, 0][diff]
}
export const overs = (n: number) => Math.floor(n / 6) + '.' + (n % 6)
export const rate = (runs: number, balls: number, scale = 6) =>
  balls ? Number(((scale * runs) / balls).toFixed(2)) : 0
export const outcomes = ['0', '1', '2', '3', '4', '6', 'W', 'Wd', 'Nb'] as const
export type Outcome = (typeof outcomes)[number]
export function roll(seed: number) {
  let x = seed | 0
  return () => {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    const r = ((x >>> 0) / 4294967296) * 100
    return outcomes[[25, 55, 67, 69, 83, 91, 96, 98, 100].findIndex((n) => r < n)]
  }
}
function innings(team: number) {
  return {
    team,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: 0,
    striker: 0,
    other: 1,
    freeHit: false,
    partnership: 0,
    bat: squads[team].map((name) => ({ name, runs: 0, balls: 0, fours: 0, sixes: 0, out: '' })),
    bowl: [9, 10, 7, 8, team === 0 ? 6 : 5].map((i) => ({
      name: squads[1 - team][i],
      balls: 0,
      runs: 0,
      wickets: 0,
    })),
    totals: [] as number[],
    done: false,
  }
}
export type Innings = ReturnType<typeof innings>
export const fresh = (cycle = 1, seq = 0) => ({
  cycle,
  seq,
  innings: [innings((cycle - 1) % 2)],
  result: '',
})
export type Game = ReturnType<typeof fresh>
export const current = (g: Game) => g.innings[g.innings.length - 1]
export function eligible(g: Game) {
  const i = current(g)
  if (g.result) return { cycle: g.cycle + 1, innings: 1, over: 1 }
  if (i.done) return { cycle: g.cycle, innings: 2, over: 1 }
  const next = i.totals.length + 1
  if (next <= 5) return { cycle: g.cycle, innings: g.innings.length, over: next }
  if (g.innings.length === 1) return { cycle: g.cycle, innings: 2, over: 1 }
  return null
}
export function deliver(g: Game, outcome: Outcome, timestamp: number) {
  if (g.result) Object.assign(g, fresh(g.cycle + 1, g.seq))
  if (current(g).done) g.innings.push(innings(1 - current(g).team))
  const i = current(g),
    index = Math.floor(i.legalBalls / 6),
    batter = i.bat[i.striker],
    bowler = i.bowl[index]
  if (i.freeHit && outcome === 'W') outcome = '0'
  const runs = Number(outcome) || 0,
    extras = Number(outcome === 'Wd' || outcome === 'Nb'),
    isLegal = !extras,
    isWicket = outcome === 'W'
  const ball = (i.legalBalls % 6) + 1,
    freeHit = i.freeHit
  i.runs += runs + extras
  i.extras += extras
  i.partnership += runs + extras
  i.totals[index] = (i.totals[index] || 0) + runs + extras
  bowler.runs += runs + extras
  if (isLegal) {
    i.legalBalls++
    bowler.balls++
    batter.balls++
    batter.runs += runs
    i.freeHit = false
    if (runs === 4) batter.fours++
    if (runs === 6) batter.sixes++
    if (isWicket) {
      i.wickets++
      bowler.wickets++
      i.partnership = 0
      batter.out = 'b ' + bowler.name
      if (i.wickets < 10 && i.legalBalls < 30) i.striker = i.wickets + 1
    }
  } else if (outcome === 'Nb') i.freeHit = true
  const complete = isLegal && i.legalBalls % 6 === 0
  if (Boolean(runs % 2) !== complete) [i.striker, i.other] = [i.other, i.striker]
  const first = g.innings[0],
    chased = g.innings.length === 2 && i.runs > first.runs
  i.done = i.legalBalls === 30 || i.wickets === 10 || chased
  if (i.done) i.freeHit = false
  if (i.done && g.innings.length === 2) {
    const margin = chased ? 10 - i.wickets : first.runs - i.runs
    g.result = margin
      ? teams[chased ? i.team : first.team] +
        ' won by ' +
        margin +
        (chased ? ' wicket' : ' run') +
        (margin === 1 ? '' : 's')
      : 'Match tied'
  }
  return {
    type: 'ball' as const,
    matchId: 'demo',
    seq: ++g.seq,
    cycle: g.cycle,
    innings: g.innings.length,
    over: index + 1,
    ball,
    outcome,
    batter: batter.name,
    batterRuns: batter.runs,
    batterBalls: batter.balls,
    bowler: bowler.name,
    runs,
    extras,
    isLegal,
    isWicket,
    freeHit,
    overEnd: complete || i.done,
    inningsEnd: i.done,
    score: {
      runs: i.runs,
      wickets: i.wickets,
      overs: overs(i.legalBalls),
      legalBalls: i.legalBalls,
      runRate: rate(i.runs, i.legalBalls),
    },
    timestamp,
    commentary: '',
    source: 'local',
  }
}
export type Ball = ReturnType<typeof deliver>
export type User = { id: string; name: string; email: string; role: 'fan' | 'admin' }
export type Chat = { id: number; name: string; text: string; timestamp: number }
export type Rank = { id: string; name: string; points: number; correct: number; total: number }
export type Prediction = {
  cycle: number
  innings: number
  over: number
  bucket: Bucket
  actual?: number | null
  endSeq?: number | null
  status: string
  points: number
}
export type Summary = {
  cycle: number
  innings: number
  team: number
  title: string
  highlights: string[]
  ai: boolean
}
export type Poll = { cycle: number; innings: number; over: number; counts: number[] }
export const reactionNames = ['Cheer', 'Fire', 'Clap'] as const
export type Reaction = (typeof reactionNames)[number]
export type Cheers = Record<Reaction, number>

export type AskContext = { asOf: number; player?: string }
export type MatchReply = {
  answer: string
  asOf: number
  cycle: number
  player?: string
  replaySeq?: number
  kind: 'stat' | 'delivery' | 'message'
}

import { it, expect } from 'vitest'
import { askMatch } from '../src/server/ai'
import { fresh, deliver, type Outcome } from '../src/shared/cricket'

function simulate(cycle: number, start: number, ...outcomes: Outcome[]) {
  const game = fresh(cycle, start - 1)
  const balls = outcomes.map((o, n) => deliver(game, o, n))
  return { game, balls }
}
const wrong = { run: async () => ({ response: 'balls' }) } as unknown as Ai
const previous = simulate(20, 1147, ...Array(18).fill('1'), '0')
const live = simulate(21, 1203, '6', 'W', '1', 'W')
const ask = (q: string) =>
  askMatch(wrong, q, live.game, live.balls, (seq) => (seq === 1165 ? previous.balls : []))
it('reads both forms of a delivery question from the archive with the original replay target', async () => {
  for (const q of [
    'give stat of ball 1165',
    'what happened on ball 1165',
    'delivery no. 1165',
    'ball #1165?',
    'show #1165',
  ]) {
    const reply = await ask(q)
    expect(reply).toMatchObject({ asOf: 1165, replaySeq: 1165, cycle: 20, kind: 'delivery' })
    expect(reply.answer).toContain('Kuldeep Yadav')
    expect(reply.answer).toContain('dot ball')
    expect(reply.answer).toContain('Australia 18/0 after 3.1')
  }
})
it('does not confuse an unknown ball, a greeting or a dismissal with remaining balls', async () => {
  for (const q of [
    'hi',
    'ball 5000',
    'ball 0',
    'ball -1',
    'ball #123',
    'ball 5 and ball 6',
    'who took Sachin’s wicket?',
  ]) {
    const reply = await ask(q)
    expect(reply.kind).toBe('message')
    expect(reply.replaySeq).toBeUndefined()
    expect(reply.answer).not.toContain('remaining')
  }
  expect((await ask('hi')).answer).toContain('Hi!')
  expect((await ask('How many balls are left?')).answer).toContain('26 balls remaining')
})
it('uses the exact batter and dismissal, even after another wicket', async () => {
  for (const q of [
    'okay tell me who took wicket of sharma',
    "who took Rohit Sharma's wicket?",
    'who dismissed rohit?',
    'who got sharma out?',
  ]) {
    const reply = await ask(q)
    expect(reply.answer).toContain('Mitchell Starc bowled Rohit Sharma for 6')
    expect(reply.replaySeq).toBe(1204)
  }
  expect((await ask('who dismissed Mitchell?')).answer).toContain('full name')
  expect((await ask('who dismissed Travis Head?')).answer).toContain('not batted yet')
  expect((await ask('who is best bowler')).answer).toContain(
    'Most wickets — Mitchell Starc (2 wickets',
  )
})
it('distinguishes still batting from a completed not-out innings and respects the requested cutoff', async () => {
  const complete = simulate(21, 1203, ...Array(30).fill('2'), 'W')
  const query = (q: string) => askMatch(wrong, q, complete.game, complete.balls)
  expect((await query('who took wicket of sharma')).answer).toContain('finished on 36 not out')
  expect((await query('who dismissed sharma through ball #1203')).answer).toContain(
    'still batting, 2 not out',
  )
  expect((await query('who is the top scorer through ball #1203')).answer).toContain(
    'Rohit Sharma — 2 runs',
  )
  expect((await ask('who dismissed sharma through ball #1203')).answer).toContain('still batting')
})
it('keeps the previous batter in scope across a demo reset, unless the fan specifies the live match', async () => {
  const next = simulate(22, 1300, '1')
  const context = { player: 'Rohit Sharma', asOf: 1203 }
  const query = (q: string) => askMatch(wrong, q, next.game, next.balls, () => live.balls, context)
  expect((await query('who took his wicket?')).replaySeq).toBe(1204)
  expect((await query('who dismissed Sharma in this match?')).answer).toContain('not batted')
  expect((await ask('who got him out?')).kind).toBe('message')
})
it('keeps a bowler lookup distinct from a batter dismissal', async () => {
  const result = await ask('Who did Mitchell Starc dismiss?')
  expect(result.answer).toContain('Rohit Sharma for 6')
  expect(result.answer).toContain('2 wickets')
  expect(result.replaySeq).toBe(1206)
})

it('uses the named innings and distinguishes economy from wicket count', async () => {
  const { game, balls } = simulate(
    1,
    20,
    ...Array(6).fill('4'),
    ...Array(24).fill('1'),
    '2',
    'Wd',
    'W',
    '0',
    '1',
  )
  const query = async (q: string) => (await askMatch(wrong, q, game, balls)).answer
  expect(await query('What was the score in the first innings?')).toBe('India 48/0 in 5.0 overs.')
  expect(await query('How many wickets did India lose?')).toBe('India lost 0 wickets.')
  expect(await query('How many wickets did India take?')).toBe('India took 1 wicket.')
  expect(await query('Who is the most economical bowler?')).toContain('Josh Hazlewood (6.00')
  expect(await query('What was the highest scoring over?')).toBe('India over 1 — 24 runs.')
  expect(await query('How many runs off the last 3 balls?')).toContain('2 runs, 1 wicket.')
  expect(await query('How many runs off the last 6 balls?')).toContain('recorded')
})

import { it, expect } from 'vitest'
import { fresh, deliver, type Outcome } from '../src/shared/cricket'
import { forecast, recap, replay } from '../src/shared/analysis'
import { ask, refusal } from '../src/server/ai'
import { alertAction } from '../src/server/alerts'

function game(outcomes: Outcome[]) {
  const g = fresh(1, 299)
  const balls = outcomes.map((outcome, index) => deliver(g, outcome, index))
  return { g, balls }
}
it('rebuilds exact scores from a nonzero cursor and recaps missed deliveries', () => {
  const { g, balls } = game(['Nb', 'Wd', 'W', '4', 'W', '6'])
  expect(replay(balls, 305)).toEqual(g)
  expect(replay(balls, 301).innings[0]).toMatchObject({ freeHit: true, legalBalls: 0, runs: 2 })
  expect(recap(balls)).toEqual({ runs: 12, wickets: 1, boundaries: 2, count: 6, featured: 304 })
  expect(recap([]).featured).toBeUndefined()
})
it('produces stable projections without altering the official score', () => {
  const { g } = game(['1', '2', '4', 'W', 'Nb'])
  const copy = structuredClone(g)
  const estimate = forecast(g)
  expect(g).toEqual(copy)
  expect(estimate).toEqual(forecast(g))
  expect(estimate.low).toBeGreaterThanOrEqual(g.innings[0].runs)
  expect(estimate.low).toBeLessThanOrEqual(estimate.median)
  expect(estimate.high).toBeGreaterThanOrEqual(estimate.median)
})
it('counts wins, ties and defences in a chase', () => {
  const { g } = game([...Array(30).fill('1'), ...Array(29).fill('1')])
  const { wins, draws, defends } = forecast(g)
  expect(wins + draws + defends).toBeCloseTo(100)
  expect(Math.min(wins, draws, defends)).toBeGreaterThan(0)
  deliver(g, '1', 100)
  expect(forecast(g).draws).toBe(100)
})
it('grounds match questions in the archived deliveries', async () => {
  const { g, balls } = game(['4', 'W', '0', '1', '1', '1'])
  const query = (q: string) => ask(undefined, q, g, balls)
  expect(await query('स्कोर क्या है?')).toBe('7/1 in 1.0 overs.')
  expect(await query('sabse zyada run kisne banaye?')).toContain('Rohit Sharma')
  expect(await query('Who took the last wicket?')).toContain(
    'Mitchell Starc bowled Rohit Sharma for 4',
  )
  expect(await query('What happened in over 1?')).toContain('7 runs, 1 wicket')
  expect(await query('What happened in over 3?')).toBe(refusal)
  expect(await query('Who is the top scorer in the last match?')).toBe(refusal)
})
it('accepts subscriptions only for browser push providers over HTTPS', () => {
  const valid = (endpoint: string) => alertAction.safeParse({ action: 'disable', endpoint }).success
  expect(valid('https://fcm.googleapis.com/fcm/send/test')).toBe(true)
  expect(valid('http://fcm.googleapis.com/fcm/send/test')).toBe(false)
  expect(valid('https://example.com/')).toBe(false)
})
it('keeps explicit questions grounded when the classifier returns the wrong intent', async () => {
  const { g, balls } = game(['1', '6', 'W', 'Wd', '0', '4', '1', '2'])
  const ai = { run: async () => ({ response: 'score' }) } as unknown as Ai
  const query = (q: string) => ask(ai, q, g, balls)
  expect(await query('How many runs in the last over?')).toBe(
    'Over 1 of this innings — 13 runs, 1 wicket.',
  )
  expect(await query('What happened this over?')).toContain('so far — 2 runs')
  expect(await query('How many sixes in the previous over?')).toContain('1 six.')
  expect(await query('Who bowled over 1?')).toContain('Mitchell Starc')
  expect(await query('How many runs has Rohit scored?')).toContain(
    'Rohit Sharma has 1 run off 1 ball.',
  )
  expect(await query('How many runs did Sachin score?')).toBe(refusal)
  expect(await query('Who is the top scorer for Australia?')).toBe(refusal)
  expect(await query('What is the capital of Spain?')).toBe(refusal)
})

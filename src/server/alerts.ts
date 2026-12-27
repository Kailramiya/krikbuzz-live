import { buildPushHTTPRequest } from '@pushforge/builder'
import { z } from 'zod'
import { type Ball, teams } from '../shared/cricket'

// Only browser push services can receive requests. Never follow endpoint redirects.
const endpoint = z
  .string()
  .max(2048)
  .url()
  .refine((value) => {
    const u = new URL(value)
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash) return false
    return (
      (u.hostname === 'fcm.googleapis.com' && /^\/(?:fcm\/send|wp)\//.test(u.pathname)) ||
      (u.hostname === 'updates.push.services.mozilla.com' && u.pathname.startsWith('/wpush/')) ||
      u.hostname === 'web.push.apple.com' ||
      u.hostname.endsWith('.push.apple.com') ||
      u.hostname.endsWith('.notify.windows.com')
    )
  })
export const subscription = z.object({
  endpoint,
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  }),
})
export const alertAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('enable'), cycle: z.number().int(), subscription }),
  z.object({ action: z.literal('disable'), endpoint }),
])
export function readKeys(value?: string): { pub: string; priv: JsonWebKey } | null {
  if (!value) return null
  return JSON.parse(atob(value.replaceAll('-', '+').replaceAll('_', '/')))
}
export async function sendWicket(
  keys: JsonWebKey,
  sub: z.infer<typeof subscription>,
  b: Ball,
  team: number,
  contact: string,
) {
  const message = await buildPushHTTPRequest({
    privateJWK: keys,
    subscription: sub,
    message: {
      adminContact: contact,
      options: { ttl: 20, urgency: 'high' },
      payload: {
        title: 'Wicket! ' + teams[team] + ' ' + b.score.runs + '/' + b.score.wickets,
        body:
          b.bowler +
          ' bowls ' +
          b.batter +
          ' for ' +
          b.batterRuns +
          ' · ' +
          b.score.overs +
          ' overs',
        seq: b.seq,
        cycle: b.cycle,
      },
    },
  })
  const res = await fetch(message.endpoint, {
    method: 'POST',
    headers: message.headers,
    body: message.body,
    redirect: 'manual',
    signal: AbortSignal.timeout(6000),
  })
  await res.body?.cancel()
  return res.status
}

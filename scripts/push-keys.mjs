import { appendFileSync, existsSync, readFileSync } from 'node:fs'
const file = '.dev.vars'
if (existsSync(file) && /^VAPID_KEYS=/m.test(readFileSync(file, 'utf8')))
  throw Error('VAPID_KEYS already exists in .dev.vars')
const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
  'sign',
  'verify',
])
const priv = await crypto.subtle.exportKey('jwk', keys.privateKey)
const pub = Buffer.from(await crypto.subtle.exportKey('raw', keys.publicKey)).toString('base64url')
const value = Buffer.from(JSON.stringify({ pub, priv })).toString('base64url')
appendFileSync(file, '\nVAPID_KEYS=' + value + '\n', { mode: 0o600 })
console.log('Web Push keys generated in .dev.vars')

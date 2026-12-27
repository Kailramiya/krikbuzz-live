import { compare, hash } from 'bcryptjs'
import { z } from 'zod'
import type { User } from '../shared/cricket'
export const signup = z.object({
  email: z.string().trim().email().max(254).toLowerCase(),
  password: z
    .string()
    .min(6)
    .refine((s) => new TextEncoder().encode(s).length <= 72),
  name: z.string().trim().min(1).max(45),
})
export const login = signup.omit({ name: true })
export type Secrets = { ADMIN_EMAIL?: string; ADMIN_PASSWORD?: string }
export function fail(error: string, status = 400) {
  return Response.json({ error }, { status })
}
const digest = async (text: string) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('')
export class Accounts {
  constructor(
    private sql: SqlStorage,
    private env: Secrets,
  ) {
    sql.exec(
      'CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE, name TEXT, password_hash TEXT, role TEXT)',
    )
    sql.exec(
      'CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, user_id TEXT, expires INTEGER)',
    )
    sql.exec('CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires)')
  }
  async authenticate(data: z.infer<typeof login> & { name?: string }) {
    const { email, password, name } = data
    const admin = this.env.ADMIN_EMAIL?.trim().toLowerCase() === email
    if (name && admin) return fail('Email already registered', 409)
    const find = () =>
      this.sql
        .exec<User & { password_hash: string }>('SELECT * FROM users WHERE email=?', email)
        .toArray()[0]
    let record = find()
    if (name && record) return fail('Email already registered', 409)
    if (!record && (name || (admin && this.env.ADMIN_PASSWORD))) {
      const passwordHash = await hash(name ? password : this.env.ADMIN_PASSWORD!, 10)
      const result = this.sql.exec(
        'INSERT OR IGNORE INTO users VALUES(?,?,?,?,?)',
        crypto.randomUUID(),
        email,
        name || 'Admin',
        passwordHash,
        admin ? 'admin' : 'fan',
      )
      if (!result.rowsWritten && name) return fail('Email already registered', 409)
      record = find()
    }
    if (!record || (!name && !(await compare(password, record.password_hash))))
      return fail('Invalid login', 401)
    const user = { id: record.id, name: record.name, email: record.email, role: record.role }
    const token = crypto.randomUUID() + crypto.randomUUID()
    this.sql.exec(
      'INSERT INTO sessions VALUES(?,?,?)',
      await digest(token),
      user.id,
      Date.now() + 86400000,
    )
    return Response.json({ token, user })
  }
  async session(req: Request, remove = false) {
    const token = req.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1]
    if (!token) return
    const key = await digest(token)
    const user = this.sql
      .exec<User>(
        'SELECT u.id,u.name,u.email,u.role FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token_hash=? AND s.expires>?',
        key,
        Date.now(),
      )
      .toArray()[0]
    if (remove) this.sql.exec('DELETE FROM sessions WHERE token_hash=?', key)
    return user
  }
}

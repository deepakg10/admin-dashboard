import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import express, { type ErrorRequestHandler, type Response } from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import helmet from 'helmet'
import { z } from 'zod'
import { analytics } from './analytics.ts'
import { ACTIONS, record } from './audit.ts'
import * as auth from './auth.ts'
import { allow, currentUser, HttpError, PERMISSIONS } from './auth.ts'
import type { Config } from './config.ts'
import { toCsv } from './csv.ts'
import type { Database } from './db.ts'
import { hashPassword, verifyPassword, wasteTime } from './password.ts'
import * as users from './users.ts'

const FRONTEND = fileURLToPath(new URL('../../frontend/dist', import.meta.url))

const loginBody = z.object({ email: z.string().trim().toLowerCase().max(254), password: z.string().max(200) })
const passwordBody = z.object({ current: z.string().max(200), password: users.password })
const idParam = z.coerce.number().int().positive().max(2_147_483_647)
const auditFilter = z.object({
  search: z.string().trim().max(100).default(''),
  action: z.enum(ACTIONS).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
})

function sendCsv(response: Response, filename: string, csv: string) {
  response.type('text/csv').attachment(filename).send(csv)
}

export function createApp(config: Config, db: Database) {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', config.TRUST_PROXY)
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: { 'upgrade-insecure-requests': config.COOKIE_SECURE ? [] : null, 'frame-ancestors': ["'none'"] },
      },
    }),
  )

  const api = express.Router()
  api.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store')
    next()
  })
  api.use(auth.requireAppRequest)
  api.use(rateLimit({ windowMs: 60_000, limit: 300, message: { error: 'Too many requests. Wait a minute.' } }))
  api.use(express.json({ limit: '20kb' }))

  api.get('/health', async (_request, response) => {
    await db.query('SELECT 1')
    response.json({ status: 'ok' })
  })

  // Failed logins are counted per address and also per account.
  const tooMany = { error: 'Too many failed attempts. Try again in 15 minutes.' }
  const attempts = { windowMs: 15 * 60_000, skipSuccessfulRequests: true, message: tooMany }
  const byAddress = rateLimit({ ...attempts, limit: 30 })
  const byAccount = rateLimit({
    ...attempts,
    limit: 10,
    keyGenerator: (request) => String(request.body?.email ?? ipKeyGenerator(request.ip ?? '')).trim().toLowerCase().slice(0, 254),
  })

  api.post('/login', byAddress, byAccount, async (request, response) => {
    const body = loginBody.parse(request.body)
    const { rows } = await db.query<{ id: number; email: string; active: boolean; password_hash: string }>(
      'SELECT id, email, active, password_hash FROM users WHERE email = $1',
      [body.email],
    )
    const user = rows[0]
    const correct = user ? await verifyPassword(body.password, user.password_hash) : await wasteTime(body.password)
    if (!user || !correct || !user.active) {
      await record(db, request, { actor: body.email, action: 'login_failed' })
      // One message for every case, so it does not reveal which accounts exist.
      throw new HttpError(401, 'The email or password is not correct.')
    }
    await db.transaction(async (tx) => {
      await tx.query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id])
      await auth.startSession(tx, response, user.id, config.SESSION_HOURS, config.COOKIE_SECURE)
      await record(tx, request, { actor: user.email, action: 'login' })
    })
    response.status(204).end()
  })

  api.use(auth.requireLogin(db)) // everything below needs a login

  api.get('/me', (_request, response) => {
    const user = currentUser(response)
    response.json({ ...user, permissions: PERMISSIONS[user.role] })
  })

  api.post('/logout', async (request, response) => {
    await auth.endSession(db, request, response)
    await record(db, request, { actor: currentUser(response).email, action: 'logout' })
    response.status(204).end()
  })

  api.post('/me/password', rateLimit({ ...attempts, limit: 10 }), async (request, response) => {
    const body = passwordBody.parse(request.body)
    const { id, email } = currentUser(response)
    const { rows } = await db.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [id])
    if (!rows[0] || !(await verifyPassword(body.current, rows[0].password_hash))) {
      throw new HttpError(400, 'Your current password is not correct.')
    }
    const passwordHash = await hashPassword(body.password)
    await db.transaction(async (tx) => {
      await tx.query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, id])
      await tx.query('DELETE FROM sessions WHERE user_id = $1', [id]) // signs out every device
      await auth.startSession(tx, response, id, config.SESSION_HOURS, config.COOKIE_SECURE)
      await record(tx, request, { actor: email, action: 'password_changed' })
    })
    response.status(204).end()
  })

  api.get('/analytics', allow('analytics:read'), async (_request, response) => {
    response.json(await analytics(db))
  })

  api.get('/users', allow('users:read'), async (request, response) => {
    response.json(await users.findUsers(db, users.userFilter.parse(request.query)))
  })

  api.get('/users.csv', allow('users:export'), async (request, response) => {
    const filter = { ...users.userFilter.parse(request.query), page: 1 }
    const found = await users.findUsers(db, filter, users.EXPORT_LIMIT)
    await record(db, request, {
      actor: currentUser(response).email,
      action: 'users_exported',
      detail: { rows: found.users.length },
    })
    const rows = found.users.map((u) => [u.id, u.name, u.email, u.role, u.active ? 'yes' : 'no', u.created_at, u.last_login_at])
    sendCsv(response, 'users.csv', toCsv(['ID', 'Name', 'Email', 'Role', 'Active', 'Created', 'Last login'], rows))
  })

  api.post('/users', allow('users:write'), async (request, response) => {
    const body = users.newUser.parse(request.body)
    const passwordHash = await hashPassword(body.password)
    const created = await db.transaction(async (tx) => {
      const user = await users.insertUser(tx, { ...body, passwordHash })
      await record(tx, request, {
        actor: currentUser(response).email,
        action: 'user_created',
        target: user.email,
        detail: { role: user.role },
      })
      return user
    })
    response.status(201).json(created)
  })

  api.patch('/users/:id', allow('users:write'), async (request, response) => {
    const id = idParam.parse(request.params.id)
    const { password, ...changes } = users.userChanges.parse(request.body)
    const me = currentUser(response)
    if (id === me.id && (changes.role !== undefined || changes.active !== undefined || password !== undefined)) {
      throw new HttpError(409, 'You cannot change your own role, access or password here.')
    }
    const passwordHash = password === undefined ? undefined : await hashPassword(password)

    const updated = await db.transaction(async (tx) => {
      await users.lockAdmins(tx)
      const before = await users.lockUser(tx, id)
      const after = { ...before, ...changes }
      if (after.email !== before.email) {
        const { rows } = await tx.query('SELECT 1 FROM users WHERE email = $1', [after.email])
        if (rows.length) throw new HttpError(409, 'Another user already has this email address.')
      }
      await tx.query(
        `UPDATE users SET name = $1, email = $2, role = $3, active = $4,
         password_hash = COALESCE($5, password_hash) WHERE id = $6`,
        [after.name, after.email, after.role, after.active, passwordHash ?? null, id],
      )
      await users.requireAnAdmin(tx)
      if (after.role !== before.role || !after.active || passwordHash) {
        await tx.query('DELETE FROM sessions WHERE user_id = $1', [id])
      }
      const changed: Record<string, unknown> = {}
      for (const key of ['name', 'email', 'role', 'active'] as const) {
        if (after[key] !== before[key]) changed[key] = [before[key], after[key]]
      }
      if (passwordHash) changed.password = true // note that it changed, never the value
      await record(tx, request, { actor: me.email, action: 'user_changed', target: before.email, detail: changed })
      return after
    })
    response.json(updated)
  })

  api.delete('/users/:id', allow('users:write'), async (request, response) => {
    const id = idParam.parse(request.params.id)
    const me = currentUser(response)
    if (id === me.id) throw new HttpError(409, 'You cannot delete your own account.')
    await db.transaction(async (tx) => {
      await users.lockAdmins(tx)
      const user = await users.lockUser(tx, id)
      await tx.query('DELETE FROM users WHERE id = $1', [id])
      await users.requireAnAdmin(tx)
      await record(tx, request, { actor: me.email, action: 'user_deleted', target: user.email, detail: { name: user.name } })
    })
    response.status(204).end()
  })

  async function findAudit(filter: z.infer<typeof auditFilter>, limit: number) {
    const where = "WHERE ($1 = '%%' OR actor ILIKE $1 OR target ILIKE $1) AND ($2::text IS NULL OR action = $2)"
    const values = [users.likeText(filter.search), filter.action ?? null]
    const total = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM audit_log ${where}`, values)
    const { rows } = await db.query<{
      id: number; at: Date; actor: string; action: string; target: string | null; detail: object; ip: string | null
    }>(
      `SELECT id::int, at, actor, action, target, detail, ip FROM audit_log ${where}
       ORDER BY audit_log.at DESC, audit_log.id DESC LIMIT $3 OFFSET $4`,
      [...values, limit, (filter.page - 1) * limit],
    )
    return { events: rows, total: total.rows[0]!.n, page: filter.page, page_size: limit }
  }

  api.get('/audit', allow('audit:read'), async (request, response) => {
    response.json(await findAudit(auditFilter.parse(request.query), 50))
  })

  api.get('/audit.csv', allow('audit:read'), async (request, response) => {
    const { events } = await findAudit({ ...auditFilter.parse(request.query), page: 1 }, users.EXPORT_LIMIT)
    await record(db, request, { actor: currentUser(response).email, action: 'log_exported', detail: { rows: events.length } })
    const rows = events.map((e) => [e.at, e.actor, e.action, e.target, JSON.stringify(e.detail), e.ip])
    sendCsv(response, 'activity-log.csv', toCsv(['Time', 'By', 'Action', 'Affected user', 'Detail', 'Address'], rows))
  })

  api.use(() => {
    throw new HttpError(404, 'Not found.')
  })
  app.use('/api', api)

  if (existsSync(FRONTEND)) app.use(express.static(FRONTEND))

  const onError: ErrorRequestHandler = (error, _request, response, next) => {
    if (response.headersSent) return next(error)
    if (error instanceof HttpError) return void response.status(error.status).json({ error: error.message })
    if (error instanceof z.ZodError) {
      return void response.status(422).json({ error: error.issues[0]?.message ?? 'Check your input.' })
    }
    // Errors from Express itself, such as broken JSON or a body that is too large.
    if (error?.expose === true && error.status >= 400 && error.status < 500) {
      return void response.status(error.status).json({ error: 'The request could not be read.' })
    }
    console.error(error)
    response.status(500).json({ error: 'Something went wrong on the server.' })
  }
  app.use(onError)
  return app
}

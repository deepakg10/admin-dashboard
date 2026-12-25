import { z } from 'zod'
import { HttpError, ROLES, type Role } from './auth.ts'
import type { Queryable } from './db.ts'

export const PAGE_SIZE = 20
export const EXPORT_LIMIT = 50_000

export interface User {
  id: number
  email: string
  name: string
  role: Role
  active: boolean
  created_at: Date
  last_login_at: Date | null
}

const COLUMNS = 'id, email, name, role, active, created_at, last_login_at'

const name = z.string().trim().min(1, 'Enter a name.').max(100).regex(/^\P{Cc}*$/u, 'Remove line breaks from the name.')
export const email = z.string().trim().toLowerCase().max(254).pipe(z.email('Enter a valid email address.'))
export const password = z.string().min(12, 'Use at least 12 characters for the password.').max(200)
const role = z.enum(ROLES)

export const newUser = z.strictObject({ name, email, role, password })
export const userChanges = z
  .strictObject({ name, email, role, active: z.boolean(), password })
  .partial()
  .refine((c) => Object.keys(c).length > 0, 'Nothing was changed.')

export const userFilter = z.object({
  search: z.string().trim().max(100).default(''),
  role: role.optional(),
  active: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
})

/** Makes % and _ match themselves in a LIKE search. */
export const likeText = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`

export async function findUsers(db: Queryable, filter: z.infer<typeof userFilter>, limit = PAGE_SIZE) {
  const where = `WHERE ($1 = '%%' OR name ILIKE $1 OR email ILIKE $1)
    AND ($2::text IS NULL OR role = $2) AND ($3::boolean IS NULL OR active = $3)`
  const values = [likeText(filter.search), filter.role ?? null, filter.active === undefined ? null : filter.active === 'true']
  const total = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM users ${where}`, values)
  const { rows } = await db.query<User>(
    `SELECT ${COLUMNS} FROM users ${where} ORDER BY lower(name), id LIMIT $4 OFFSET $5`,
    [...values, limit, (filter.page - 1) * limit],
  )
  return { users: rows, total: total.rows[0]!.n, page: filter.page, page_size: limit }
}

export async function lockUser(tx: Queryable, id: number): Promise<User> {
  const { rows } = await tx.query<User>(`SELECT ${COLUMNS} FROM users WHERE id = $1 FOR UPDATE`, [id])
  if (!rows[0]) throw new HttpError(404, 'This user no longer exists.')
  return rows[0]
}

/** Call before any row lock. It makes changes to administrators wait for each other. */
export const lockAdmins = (tx: Queryable) => tx.query('SELECT pg_advisory_xact_lock(72032)')

export async function requireAnAdmin(tx: Queryable) {
  const { rows } = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND active")
  if (rows[0]!.n === 0) throw new HttpError(409, 'At least one active administrator is needed.')
}

export async function insertUser(
  tx: Queryable,
  user: { name: string; email: string; role: Role; passwordHash: string },
): Promise<User> {
  const { rows } = await tx.query<User>(
    `INSERT INTO users (name, email, role, password_hash) VALUES ($1, $2, $3, $4)
     ON CONFLICT (email) DO NOTHING RETURNING ${COLUMNS}`,
    [user.name, user.email, user.role, user.passwordHash],
  )
  if (!rows[0]) throw new HttpError(409, 'Another user already has this email address.')
  return rows[0]
}

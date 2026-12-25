import { createHash, randomBytes } from 'node:crypto'
import type { NextFunction, Request, RequestHandler, Response } from 'express'
import type { Queryable } from './db.ts'

export const ROLES = ['admin', 'manager', 'viewer'] as const
export type Role = (typeof ROLES)[number]
export type Permission = 'analytics:read' | 'users:read' | 'users:write' | 'users:export' | 'audit:read'

export const PERMISSIONS: Record<Role, readonly Permission[]> = {
  viewer: ['analytics:read'],
  manager: ['analytics:read', 'users:read', 'users:export'],
  admin: ['analytics:read', 'users:read', 'users:export', 'users:write', 'audit:read'],
}

export interface CurrentUser {
  id: number
  email: string
  name: string
  role: Role
}

export class HttpError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const COOKIE = 'dashboard_session'
const hash = (token: string) => createHash('sha256').update(token).digest('hex')

export function sessionToken(request: Request): string {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=')
    if (name === COOKIE && value) return value
  }
  return ''
}

/** Only a hash is stored, so a leaked database does not leak usable sessions. */
export async function startSession(db: Queryable, response: Response, userId: number, hours: number, secure: boolean) {
  const token = randomBytes(32).toString('base64url')
  await db.query('DELETE FROM sessions WHERE expires_at < now()')
  await db.query('INSERT INTO sessions VALUES ($1, $2, $3)', [hash(token), userId, new Date(Date.now() + hours * 3_600_000)])
  response.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure, maxAge: hours * 3_600_000 })
}

export async function endSession(db: Queryable, request: Request, response: Response) {
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [hash(sessionToken(request))])
  response.clearCookie(COOKIE)
}

/** Loads the user on every request, so a changed role or a blocked account applies at once. */
export function requireLogin(db: Queryable): RequestHandler {
  return async (request: Request, response: Response, next: NextFunction) => {
    const { rows } = await db.query<CurrentUser>(
      `SELECT u.id, u.email, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`,
      [hash(sessionToken(request))],
    )
    if (!rows[0]) throw new HttpError(401, 'Sign in to continue.')
    response.locals.user = rows[0]
    next()
  }
}

export const currentUser = (response: Response) => response.locals.user as CurrentUser

export function allow(permission: Permission): RequestHandler {
  return (_request, response, next) => {
    if (!PERMISSIONS[currentUser(response).role].includes(permission)) {
      throw new HttpError(403, 'Your role does not allow this.')
    }
    next()
  }
}

/** Blocks cross-site form posts: other sites cannot add this header to a request. */
export const requireAppRequest: RequestHandler = (request, _response, next) => {
  if (!['GET', 'HEAD'].includes(request.method) && request.get('x-requested-with') !== 'app') {
    throw new HttpError(403, 'This request did not come from the app.')
  }
  next()
}

import type { Request } from 'express'
import type { Queryable } from './db.ts'

export const ACTIONS = [
  'login', 'login_failed', 'logout', 'password_changed',
  'user_created', 'user_changed', 'user_deleted', 'users_exported', 'log_exported',
] as const

export interface AuditEvent {
  actor: string
  action: (typeof ACTIONS)[number]
  target?: string
  detail?: Record<string, unknown>
}

/** Pass the transaction of the change itself, so neither can be saved without the other. */
export async function record(db: Queryable, request: Request | null, event: AuditEvent): Promise<void> {
  await db.query('INSERT INTO audit_log (actor, action, target, detail, ip) VALUES ($1, $2, $3, $4, $5)', [
    event.actor,
    event.action,
    event.target ?? null,
    JSON.stringify(event.detail ?? {}),
    request?.ip ?? null,
  ])
}

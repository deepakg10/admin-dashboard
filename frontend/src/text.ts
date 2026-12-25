import type { AuditEvent } from './api'

export const ACTION_NAMES: Record<string, string> = {
  login: 'Signed in',
  login_failed: 'Failed login',
  logout: 'Signed out',
  password_changed: 'Password changed',
  user_created: 'User added',
  user_changed: 'User changed',
  user_deleted: 'User deleted',
  users_exported: 'Users exported',
  log_exported: 'Log exported',
}

/** Tells one log entry as a sentence that follows the name of the person who did it. */
export function describe(event: AuditEvent): string {
  const { action, target, detail } = event
  switch (action) {
    case 'login': return 'signed in'
    case 'login_failed': return 'failed to sign in'
    case 'logout': return 'signed out'
    case 'password_changed': return 'changed their password'
    case 'user_created': return `added ${target} as ${detail.role}`
    case 'user_deleted': return `deleted ${target}`
    case 'users_exported': return `exported ${detail.rows} users`
    case 'log_exported': return `exported ${detail.rows} log entries`
    case 'user_changed': {
      const parts = Object.entries(detail).map(([key, value]) => {
        if (key === 'password') return 'set a new password'
        const [from, to] = value as [unknown, unknown]
        if (key === 'active') return to ? 'gave access back' : 'blocked access'
        return `changed ${key} from ${from} to ${to}`
      })
      return parts.length ? `${parts.join(', ')} for ${target}` : `saved ${target} without changes`
    }
    default: return action
  }
}

export const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Never'

export const formatTime = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

/** Chart days arrive as UTC dates such as 2026-03-01. */
export const formatDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export function niceMax(value: number): number {
  if (value <= 4) return 4
  const power = 10 ** Math.floor(Math.log10(value))
  return [1, 2, 4, 6, 8, 10].map((m) => m * power).find((n) => n >= value)!
}

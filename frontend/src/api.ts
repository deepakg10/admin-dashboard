export type Role = 'admin' | 'manager' | 'viewer'

export interface Me {
  id: number
  email: string
  name: string
  role: Role
  permissions: string[]
}

export interface User {
  id: number
  email: string
  name: string
  role: Role
  active: boolean
  created_at: string
  last_login_at: string | null
}

export interface UserPage {
  users: User[]
  total: number
  page: number
  page_size: number
}

export interface AuditEvent {
  id: number
  at: string
  actor: string
  action: string
  target: string | null
  detail: Record<string, unknown>
  ip: string | null
}

export interface AuditPage {
  events: AuditEvent[]
  total: number
  page: number
  page_size: number
}

export interface Point {
  day: string
  count: number
}

export interface Analytics {
  totals: { users: number; active: number; seen_30d: number; failed_logins_24h: number }
  roles: { role: Role; count: number }[]
  logins: Point[]
  signups: Point[]
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

async function send(method: string, path: string, data?: unknown): Promise<Response> {
  let response: Response
  try {
    response = await fetch('/api' + path, {
      method,
      headers: {
        'X-Requested-With': 'app',
        ...(data === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    })
  } catch {
    throw new ApiError('Could not reach the server. Check that the backend is running.', 0)
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new ApiError(body?.error ?? `The server returned an error (${response.status}).`, response.status)
  }
  return response
}

const read = async <T>(path: string) => (await (await send('GET', path)).json()) as T

export type Query = Record<string, string | number | undefined>
export function queryString(query: Query): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value))
  return params.size ? `?${params}` : ''
}

export const api = {
  login: (email: string, password: string) => send('POST', '/login', { email, password }),
  logout: () => send('POST', '/logout'),
  me: () => read<Me>('/me'),
  changePassword: (current: string, password: string) => send('POST', '/me/password', { current, password }),
  analytics: () => read<Analytics>('/analytics'),
  users: (query: Query) => read<UserPage>('/users' + queryString(query)),
  addUser: (data: object) => send('POST', '/users', data),
  changeUser: (id: number, data: object) => send('PATCH', `/users/${id}`, data),
  deleteUser: (id: number) => send('DELETE', `/users/${id}`),
  audit: (query: Query) => read<AuditPage>('/audit' + queryString(query)),
  async download(path: string, filename: string, query: Query) {
    const url = URL.createObjectURL(await (await send('GET', path + queryString(query))).blob())
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.click()
    URL.revokeObjectURL(url)
  },
}

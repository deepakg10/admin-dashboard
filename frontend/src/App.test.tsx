import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { queryString, type AuditEvent, type Me } from './api'
import App from './App'
import { describe as tell, formatDate, niceMax } from './text'

const admin: Me = {
  id: 1, name: 'Root', email: 'root@example.com', role: 'admin',
  permissions: ['analytics:read', 'users:read', 'users:export', 'users:write', 'audit:read'],
}
const viewer: Me = { ...admin, name: 'Vi', role: 'viewer', permissions: ['analytics:read'] }
const user = (id: number, name: string) => ({
  id, name, email: `${name.toLowerCase()}@example.com`, role: 'viewer', active: id !== 3,
  created_at: '2026-03-01T10:00:00Z', last_login_at: null,
})
const event = (id: number, action: string, extra: Partial<AuditEvent> = {}): AuditEvent => ({
  id, action, at: '2026-03-01T10:00:00Z', actor: 'root@example.com', target: null, detail: {}, ip: '192.0.2.1', ...extra,
})

let answers: Record<string, { status?: number; body?: unknown }>
const fetchMock = vi.fn()
const sent = (method: string, path: string) =>
  fetchMock.mock.calls.filter(([url, init]) => init.method === method && url.startsWith('/api' + path))

beforeEach(() => {
  answers = {
    'GET /me': { body: admin },
    'GET /analytics': {
      body: {
        totals: { users: 5, active: 4, seen_30d: 3, failed_logins_24h: 1 },
        roles: [{ role: 'admin', count: 1 }, { role: 'manager', count: 0 }, { role: 'viewer', count: 4 }],
        logins: [{ day: '2026-03-01', count: 2 }, { day: '2026-03-02', count: 0 }, { day: '2026-03-03', count: 1 }],
        signups: [{ day: '2026-02-23', count: 1 }, { day: '2026-03-02', count: 4 }],
      },
    },
    'GET /users': { body: { users: [user(1, 'Root'), user(2, 'Asha'), user(3, 'Ben')], total: 45, page: 1, page_size: 20 } },
    'GET /audit': {
      body: {
        events: [event(3, 'login_failed', { actor: '<b>x</b>' }), event(2, 'login'), event(1, 'logout', { at: '2026-02-27T10:00:00Z' })],
        total: 3, page: 1, page_size: 50,
      },
    },
  }
  fetchMock.mockReset()
  fetchMock.mockImplementation((path: string, init: RequestInit) => {
    const { status = 200, body } = answers[`${init.method} ${path.replace('/api', '').split('?')[0]}`] ?? { status: 204 }
    return Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status }))
  })
  vi.stubGlobal('fetch', fetchMock)
  // jsdom does not implement the dialog element.
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
afterEach(cleanup)

const click = (name: string) => userEvent.click(screen.getByRole('button', { name }))

async function openUsers() {
  render(<App />)
  await userEvent.click(await screen.findByRole('button', { name: 'Users' }))
  await screen.findByText('Asha')
}

test('signs in and out', async () => {
  answers['GET /me'] = { status: 401, body: { error: 'Sign in to continue.' } }
  answers['POST /login'] = { status: 401, body: { error: 'The email or password is not correct.' } }
  render(<App />)
  await userEvent.type(await screen.findByLabelText('Email'), 'root@example.com')
  await userEvent.type(screen.getByLabelText('Password'), 'a-long-password')
  await click('Sign in')
  expect((await screen.findByRole('alert')).textContent).toContain('not correct')
  answers['POST /login'] = { status: 204 }
  answers['GET /me'] = { body: admin }
  await click('Sign in')
  expect(await screen.findByText(/5 people have an account and 3 signed in/)).toBeTruthy()
  expect(screen.getByText(/1 failed login since yesterday/)).toBeTruthy()
  await click('Sign out')
  expect(await screen.findByLabelText('Email')).toBeTruthy()
})

test('shows only the pages a role may open', async () => {
  answers['GET /me'] = { body: viewer }
  render(<App />)
  expect(await screen.findByRole('button', { name: 'Overview' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Users' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Activity log' })).toBeNull()
})

test('managers can look at users but not edit them', async () => {
  answers['GET /me'] = { body: { ...admin, permissions: ['users:read', 'users:export'] } }
  await openUsers()
  expect(screen.queryByRole('button', { name: 'Add user' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Edit Asha' })).toBeNull()
})

test('charts have a tooltip and a table', async () => {
  render(<App />)
  const chart = await screen.findByRole('img', { name: /Logins per day/ })
  fireEvent.mouseEnter(chart.querySelector('.hit')!)
  expect(screen.getByText('1 Mar', { selector: 'strong' }).parentElement!.textContent).toContain('2 logins')
  fireEvent.mouseLeave(chart.parentElement!)
  expect(screen.queryByText('1 Mar', { selector: 'strong' })).toBeNull()
  expect(within(screen.getAllByRole('table')[0]!).getAllByRole('row')).toHaveLength(3)
})

test('searches, filters and pages', async () => {
  await openUsers()
  await click('Next')
  await waitFor(() => expect(sent('GET', '/users').at(-1)![0]).toContain('page=2'))
  await userEvent.type(screen.getByLabelText('Search users'), 'ash')
  await userEvent.selectOptions(screen.getByLabelText('Role'), 'manager')
  await userEvent.selectOptions(screen.getByLabelText('Access'), 'false')
  await waitFor(() => expect(sent('GET', '/users').at(-1)![0]).toBe('/api/users?search=ash&role=manager&active=false&page=1'))
})

test('adds a user and shows why it was refused', async () => {
  await openUsers()
  await click('Add user')
  const dialog = within(screen.getByRole('dialog'))
  await userEvent.type(dialog.getByLabelText('Name'), 'Cy')
  await userEvent.type(dialog.getByLabelText('Email'), 'cy@example.com')
  await userEvent.type(dialog.getByLabelText(/Password/), 'a-long-password')
  answers['POST /users'] = { status: 409, body: { error: 'Another user already has this email address.' } }
  await userEvent.click(dialog.getByRole('button', { name: 'Add user' }))
  expect((await dialog.findByRole('alert')).textContent).toContain('already has this email')
  answers['POST /users'] = { status: 201, body: {} }
  await userEvent.click(dialog.getByRole('button', { name: 'Add user' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(JSON.parse(sent('POST', '/users')[0]![1].body)).toEqual({ name: 'Cy', email: 'cy@example.com', role: 'viewer', password: 'a-long-password' })
})

test('edits and deletes a user after confirmation', async () => {
  await openUsers()
  await click('Edit Asha')
  await userEvent.click(screen.getByLabelText('Can sign in'))
  await click('Save changes')
  await waitFor(() => expect(sent('PATCH', '/users/2')).toHaveLength(1))
  expect(JSON.parse(sent('PATCH', '/users/2')[0]![1].body)).toEqual({ name: 'Asha', email: 'asha@example.com', role: 'viewer', active: false })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  await click('Edit Asha')
  await click('Delete')
  expect(sent('DELETE', '/users')).toHaveLength(0)
  await click('Keep')
  await click('Delete')
  await click('Delete account')
  await waitFor(() => expect(sent('DELETE', '/users/2')).toHaveLength(1))
})

test('your own role cannot be edited', async () => {
  await openUsers()
  await click('Edit Root')
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).queryByLabelText('Role')).toBeNull()
  fireEvent(dialog, new Event('cancel', { cancelable: true }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('exports with the current filters', async () => {
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
  const save = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  await openUsers()
  await userEvent.selectOptions(screen.getByLabelText('Role'), 'viewer')
  await click('Export CSV')
  await waitFor(() => expect(save).toHaveBeenCalledOnce())
  expect(sent('GET', '/users.csv')[0]![0]).toBe('/api/users.csv?role=viewer')
  answers['GET /users.csv'] = { status: 403, body: { error: 'Your role does not allow this.' } }
  await click('Export CSV')
  expect((await screen.findByRole('alert')).textContent).toContain('does not allow')
})

test('activity log groups by day and shows names as text', async () => {
  render(<App />)
  await userEvent.click(await screen.findByRole('button', { name: 'Activity log' }))
  expect(await screen.findByText('<b>x</b>')).toBeTruthy()
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(2)
  answers['GET /audit'] = { body: { events: [], total: 0, page: 1, page_size: 50 } }
  await userEvent.selectOptions(screen.getByLabelText('Action'), 'logout')
  expect(await screen.findByText('No activity matches these filters.')).toBeTruthy()
})

test('changes the password', async () => {
  render(<App />)
  await userEvent.click(await screen.findByRole('button', { name: 'Change password' }))
  const dialog = within(screen.getByRole('dialog'))
  await userEvent.type(dialog.getByLabelText('Current password'), 'old')
  await userEvent.type(dialog.getByLabelText(/^New password/), 'new-long-password')
  await userEvent.type(dialog.getByLabelText('Repeat new password'), 'different')
  await userEvent.click(dialog.getByRole('button', { name: 'Change password' }))
  expect(dialog.getByRole('alert').textContent).toContain('different')
  await userEvent.clear(dialog.getByLabelText('Repeat new password'))
  await userEvent.type(dialog.getByLabelText('Repeat new password'), 'new-long-password')
  await userEvent.click(dialog.getByRole('button', { name: 'Change password' }))
  expect(await dialog.findByText(/other devices were signed out/)).toBeTruthy()
  await click('Close')
})

test('reports a server that cannot be reached', async () => {
  fetchMock.mockRejectedValue(new TypeError())
  render(<App />)
  expect((await screen.findByRole('alert')).textContent).toContain('Could not reach the server')
})

test('log sentences', () => {
  const change = (detail: Record<string, unknown>) => tell(event(1, 'user_changed', { target: 'a@x.com', detail }))
  expect(change({ role: ['viewer', 'admin'], password: true })).toBe('changed role from viewer to admin, set a new password for a@x.com')
  expect(change({ active: [true, false] })).toBe('blocked access for a@x.com')
  expect(change({ active: [false, true] })).toBe('gave access back for a@x.com')
  expect(change({})).toBe('saved a@x.com without changes')
  expect(tell(event(1, 'user_created', { target: 'a@x.com', detail: { role: 'viewer' } }))).toBe('added a@x.com as viewer')
  expect(tell(event(1, 'users_exported', { detail: { rows: 4 } }))).toBe('exported 4 users')
  for (const action of ['login', 'logout', 'password_changed', 'user_deleted', 'log_exported', 'other']) expect(tell(event(1, action))).toBeTruthy()
})

test('helpers', () => {
  expect(formatDate(null)).toBe('Never')
  expect([2, 37].map(niceMax)).toEqual([4, 40])
  expect(queryString({ a: '', b: 'x y', c: undefined })).toBe('?b=x+y')
  expect(queryString({})).toBe('')
})

import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../src/db.ts'
import { addUser, auditActions, client, PASSWORD, signIn, testDatabase } from './helpers.ts'

let db: Database
let ids: Record<'admin' | 'manager' | 'viewer', number>

beforeEach(async () => {
  db = await testDatabase()
  ids = {
    admin: (await addUser(db, 'admin')).id,
    manager: (await addUser(db, 'manager')).id,
    viewer: (await addUser(db, 'viewer')).id,
  }
})

const newcomer = { name: 'Asha Rao', email: 'asha@example.com', role: 'viewer', password: PASSWORD }

describe('signing in', () => {
  test('sets a protected cookie and is logged', async () => {
    const response = await client(db).post('/api/login').send({ email: ' ADMIN@example.com ', password: PASSWORD })
    expect(response.status).toBe(204)
    expect(response.headers['set-cookie']![0]).toMatch(/HttpOnly; SameSite=Strict/)
    expect(await auditActions(db)).toEqual(['login'])
  })

  test('gives the same answer for a wrong password, unknown user and blocked user', async () => {
    await db.query("UPDATE users SET active = false WHERE role = 'viewer'")
    const agent = client(db)
    const answers = []
    for (const [email, password] of [['admin', 'wrong'], ['nobody', PASSWORD], ['viewer', PASSWORD]]) {
      const r = await agent.post('/api/login').send({ email: `${email}@example.com`, password })
      answers.push([r.status, r.body.error])
    }
    expect(new Set(answers.map(String)).size).toBe(1)
    expect(answers[0]![0]).toBe(401)
    expect(await auditActions(db)).toEqual(['login_failed', 'login_failed', 'login_failed'])
  })

  test('is limited per account', async () => {
    const agent = client(db)
    const codes = []
    for (let i = 0; i < 11; i++) {
      const email = i % 2 ? 'admin@example.com' : ' Admin@Example.com' // other spellings count too
      codes.push((await agent.post('/api/login').send({ email, password: 'wrong' })).status)
    }
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true)
    expect(codes[10]).toBe(429)
  })

  test('signing out ends the session on the server', async () => {
    const agent = await signIn(db, 'viewer')
    await agent.get('/api/me').expect(200)
    await agent.post('/api/logout').expect(204)
    expect((await db.query('SELECT * FROM sessions')).rows).toHaveLength(0)
    await agent.get('/api/me').expect(401)
  })

  test('sessions expire', async () => {
    const agent = await signIn(db, 'viewer')
    await db.query("UPDATE sessions SET expires_at = now() - interval '1 second'")
    await agent.get('/api/me').expect(401)
  })

  test('changing the password signs out other devices', async () => {
    const [here, elsewhere] = [await signIn(db, 'viewer'), await signIn(db, 'viewer')]
    await here.post('/api/me/password').send({ current: 'wrong', password: 'brand-new-password' }).expect(400)
    await here.post('/api/me/password').send({ current: PASSWORD, password: 'short' }).expect(422)
    await here.post('/api/me/password').send({ current: PASSWORD, password: 'brand-new-password' }).expect(204)
    await here.get('/api/me').expect(200)
    await elsewhere.get('/api/me').expect(401)
    await signIn(db, 'viewer', 'brand-new-password')
  })
})

describe('permissions', () => {
  const routes = [
    ['get', '/api/analytics', [200, 200, 200]],
    ['get', '/api/users', [403, 200, 200]],
    ['get', '/api/users.csv', [403, 200, 200]],
    ['post', '/api/users', [403, 403, 422]],
    ['patch', '/api/users/999', [403, 403, 422]],
    ['delete', '/api/users/999', [403, 403, 404]],
    ['get', '/api/audit', [403, 403, 200]],
    ['get', '/api/audit.csv', [403, 403, 200]],
  ] as const

  test.each(routes)('%s %s', async (method, path, expected) => {
    await client(db)[method](path).expect(401)
    for (const [i, role] of (['viewer', 'manager', 'admin'] as const).entries()) {
      const response = await (await signIn(db, role))[method](path)
      expect([role, response.status]).toEqual([role, expected[i]])
    }
  })

  test('a changed role or blocked account applies at once', async () => {
    const [admin, manager] = [await signIn(db, 'admin'), await signIn(db, 'manager')]
    await admin.patch(`/api/users/${ids.manager}`).send({ active: false }).expect(200)
    await manager.get('/api/users').expect(401)
  })

  test('cross-site requests are refused', async () => {
    const agent = await signIn(db, 'admin')
    await agent.post('/api/users').set('X-Requested-With', 'other').send(newcomer).expect(403)
  })
})

describe('managing users', () => {
  test('create, change and delete are logged with what changed', async () => {
    const admin = await signIn(db, 'admin')
    const created = await admin.post('/api/users').send(newcomer).expect(201)
    expect(JSON.stringify(created.body)).not.toMatch(/password|scrypt/)
    const path = `/api/users/${created.body.id}`
    await admin.patch(path).send({ role: 'manager', password: 'another-password' }).expect(200)
    await admin.delete(path).expect(204)
    await admin.delete(path).expect(404)

    const { events } = (await admin.get('/api/audit').expect(200)).body
    expect(events.map((e: { action: string }) => e.action)).toEqual(['user_deleted', 'user_changed', 'user_created', 'login'])
    expect(events[1].detail).toEqual({ role: ['viewer', 'manager'], password: true })
    expect(events[1].actor).toBe('admin@example.com')
  })

  test('email addresses are unique', async () => {
    const admin = await signIn(db, 'admin')
    await admin.post('/api/users').send({ ...newcomer, email: 'VIEWER@example.com' }).expect(409)
    await admin.patch(`/api/users/${ids.manager}`).send({ email: 'viewer@example.com' }).expect(409)
  })

  test('you cannot lock yourself out', async () => {
    const admin = await signIn(db, 'admin')
    await admin.patch(`/api/users/${ids.admin}`).send({ role: 'viewer' }).expect(409)
    await admin.patch(`/api/users/${ids.admin}`).send({ active: false }).expect(409)
    await admin.delete(`/api/users/${ids.admin}`).expect(409)
    await admin.patch(`/api/users/${ids.admin}`).send({ name: 'New name' }).expect(200)
  })

  test('two administrators cannot remove each other at the same moment', async () => {
    const other = await addUser(db, 'admin', 'other')
    const [a, b] = [await signIn(db, 'admin'), await signIn(db, 'other')]
    await Promise.all([a.delete(`/api/users/${other.id}`), b.delete(`/api/users/${ids.admin}`)])
    const { rows } = await db.query("SELECT id FROM users WHERE role = 'admin' AND active")
    expect(rows).toHaveLength(1)
  })

  test('search, filters and pages', async () => {
    for (let i = 0; i < 25; i++) await addUser(db, 'viewer', `user${i}`)
    const manager = await signIn(db, 'manager')
    const get = async (query: string) => (await manager.get(`/api/users?${query}`).expect(200)).body
    expect((await get('page=2')).users).toHaveLength(8)
    expect((await get('search=USER1')).total).toBe(11)
    expect((await get('search=%25')).total).toBe(0)
    expect((await get("search=' OR 1=1 --")).total).toBe(0)
    expect((await get('role=manager&active=true')).total).toBe(1)
    await manager.get('/api/users?page=0').expect(422)
    await manager.get('/api/users?role=owner').expect(422)
  })

  test('the export is safe to open in a spreadsheet', async () => {
    await db.query('UPDATE users SET name = $1 WHERE id = $2', ['=HYPERLINK("http://evil.example")', ids.viewer])
    const response = await (await signIn(db, 'manager')).get('/api/users.csv').expect(200)
    expect(response.headers['content-disposition']).toContain('users.csv')
    expect(response.text).toContain(`"'=HYPERLINK(""http://evil.example"")"`)
    expect(response.text).not.toContain('scrypt')
    expect(await auditActions(db)).toContain('users_exported')
  })
})

describe('audit log', () => {
  test('cannot be changed or deleted', async () => {
    await signIn(db, 'admin')
    await expect(db.query("UPDATE audit_log SET actor = 'x'")).rejects.toThrow('cannot be changed')
    await expect(db.query('DELETE FROM audit_log')).rejects.toThrow('cannot be changed')
  })

  test('can be filtered', async () => {
    await signIn(db, 'viewer')
    const admin = await signIn(db, 'admin')
    const { body } = await admin.get('/api/audit?action=login&search=viewer').expect(200)
    expect(body.total).toBe(1)
    await admin.get('/api/audit?action=unknown').expect(422)
  })
})

describe('server', () => {
  test('sends security headers', async () => {
    const { headers } = await client(db).get('/api/health').expect(200)
    expect(headers['content-security-policy']).toContain("default-src 'self'")
    expect(headers['cache-control']).toBe('no-store')
    expect(headers['x-powered-by']).toBeUndefined()
  })

  test('handles broken and oversized requests', async () => {
    const agent = client(db)
    await agent.post('/api/login').set('Content-Type', 'application/json').send('{broken').expect(400)
    await agent.post('/api/login').send({ email: 'x'.repeat(30_000) }).expect(413)
    await agent.post('/api/login').send({ email: { $ne: 1 } }).expect(422)
    await (await signIn(db, 'admin')).get('/api/nothing').expect(404)
    await (await signIn(db, 'admin')).delete('/api/users/abc').expect(422)
  })

  test('hides internal errors', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = { ...db, query: () => Promise.reject(new Error('secret table name')) } as Database
    const response = await client(broken).get('/api/health').expect(500)
    expect(response.text).not.toContain('secret')
    log.mockRestore()
  })
})

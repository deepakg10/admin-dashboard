import { beforeAll, describe, expect, test } from 'vitest'
import { loadConfig } from '../src/config.ts'
import { toCsv } from '../src/csv.ts'
import type { Database } from '../src/db.ts'
import { addDemo } from '../src/demo.ts'
import { analytics } from '../src/analytics.ts'
import { hashPassword, verifyPassword, wasteTime } from '../src/password.ts'
import { prepare } from '../src/setup.ts'
import { likeText, newUser } from '../src/users.ts'
import { testDatabase } from './helpers.ts'

describe('passwords', () => {
  test('only the right password matches', async () => {
    const stored = await hashPassword('correct horse')
    expect(stored).not.toContain('correct')
    expect(await verifyPassword('correct horse', stored)).toBe(true)
    expect(await verifyPassword('Correct horse', stored)).toBe(false)
  })
  test('the same password gives a different hash each time', async () => {
    expect(await hashPassword('x')).not.toBe(await hashPassword('x'))
  })
  test('invalid stored values never match', async () => {
    expect(await verifyPassword('no-login', 'no-login')).toBe(false)
    expect(await verifyPassword('', '')).toBe(false)
    expect(await wasteTime('anything')).toBe(false)
  })
})

describe('CSV', () => {
  const line = (value: unknown) => toCsv(['h'], [[value]]).split('\r\n').slice(1).join('\r\n').trimEnd()
  test.each(['=1+1', '+1', '-1', '@SUM(A1)', ' =1', '\t=1'])('%j cannot run as a formula', (value) => {
    expect(line(value)).toBe(`'${value}`)
  })
  test('quotes, commas and line breaks are escaped', () => {
    expect(line('a "b", c')).toBe('"a ""b"", c"')
    expect(line('a\nb')).toBe('"a\nb"')
  })
  test('empty values and dates', () => {
    expect(line(null)).toBe('')
    expect(line(new Date(0))).toBe('1970-01-01T00:00:00.000Z')
  })
})

describe('settings', () => {
  test('defaults', () => {
    expect(loadConfig({ DATABASE_URL: 'x', ADMIN_EMAIL: '', ADMIN_PASSWORD: '' })).toMatchObject({ PORT: 3000, COOKIE_SECURE: false })
  })
  test('errors name the setting but not its value', () => {
    const load = () => loadConfig({ DATABASE_URL: 'x', ADMIN_PASSWORD: 'short-pw' })
    expect(load).toThrow('ADMIN_PASSWORD')
    expect(load).not.toThrow('short-pw')
    expect(() => loadConfig({})).toThrow('DATABASE_URL')
  })
})

describe('input', () => {
  const valid = { name: ' Asha ', email: ' ASHA@Example.com ', role: 'viewer', password: 'long enough pw' }
  test('is cleaned', () => {
    expect(newUser.parse(valid)).toMatchObject({ name: 'Asha', email: 'asha@example.com' })
  })
  test.each([{ name: ' ' }, { name: 'a\nb' }, { email: 'nope' }, { role: 'owner' }, { password: 'short' }, { id: 1 }])(
    'is refused: %j',
    (change) => expect(newUser.safeParse({ ...valid, ...change }).success).toBe(false),
  )
  test('search text is escaped', () => {
    expect(likeText('50%_\\')).toBe('%50\\%\\_\\\\%')
  })
})

describe('first start', () => {
  let db: Database
  beforeAll(async () => { db = await testDatabase() })

  test('creates one administrator', async () => {
    const base = { DATABASE_URL: 'x' }
    expect(await prepare(db, loadConfig(base))).toBe('admin-needed')
    const config = loadConfig({ ...base, ADMIN_EMAIL: 'Root@example.com', ADMIN_PASSWORD: 'first-password-1' })
    expect(await prepare(db, config)).toBe('admin-created')
    expect(await prepare(db, config)).toBe('ready')
  })
  test('demo data can be added once and fills the charts', async () => {
    expect(await addDemo(db)).toBe(48)
    expect(await addDemo(db)).toBe(0)
    const data = await analytics(db)
    expect(data.totals.users).toBe(49)
    expect(data.logins).toHaveLength(30)
    expect(data.signups).toHaveLength(12)
    expect(data.signups.reduce((sum, p) => sum + p.count, 0)).toBeGreaterThan(40)
    expect(data.roles.map((r) => r.role)).toEqual(['admin', 'manager', 'viewer'])
  })
})

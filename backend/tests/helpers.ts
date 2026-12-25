import { PGlite, type Transaction } from '@electric-sql/pglite'
import request from 'supertest'
import { createApp } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'
import { connect, createSchema, type Database, type Queryable } from '../src/db.ts'
import { hashPassword } from '../src/password.ts'
import type { Role } from '../src/auth.ts'
import { insertUser } from '../src/users.ts'

export const PASSWORD = 'a-long-test-password'
export const config = loadConfig({ DATABASE_URL: 'unused' })
let passwordHash: Promise<string> | undefined

let shared: Database | undefined

/** An empty database for one test. The server itself is started once per test file. */
export async function testDatabase(): Promise<Database> {
  shared ??= await openDatabase()
  await shared.query('TRUNCATE users, sessions, audit_log RESTART IDENTITY')
  return shared
}

/** PostgreSQL inside the test process. Set TEST_DATABASE_URL to use a real server instead. */
async function openDatabase(): Promise<Database> {
  let db: Database
  if (process.env.TEST_DATABASE_URL) {
    db = connect(process.env.TEST_DATABASE_URL)
    await db.query('DROP TABLE IF EXISTS sessions, users, audit_log')
  } else {
    const lite = new PGlite()
    const wrap = (client: PGlite | Transaction): Queryable => ({
      async query<T>(sql: string, params: unknown[] = []) {
        const result = await client.query<T>(sql, params)
        return { rows: result.rows, count: result.affectedRows || result.rows.length }
      },
    })
    db = {
      ...wrap(lite),
      transaction: (work) => lite.transaction((tx) => work(wrap(tx))) as never,
      close: () => lite.close(),
    }
  }
  await createSchema(db)
  return db
}

export async function addUser(db: Database, role: Role, name: string = role) {
  passwordHash ??= hashPassword(PASSWORD)
  return insertUser(db, { name, email: `${name}@example.com`, role, passwordHash: await passwordHash })
}

export function client(db: Database) {
  const agent = request.agent(createApp(config, db))
  agent.set('X-Requested-With', 'app')
  return agent
}

export async function signIn(db: Database, name: string, password = PASSWORD) {
  const agent = client(db)
  await agent.post('/api/login').send({ email: `${name}@example.com`, password }).expect(204)
  return agent
}

export async function auditActions(db: Database) {
  const { rows } = await db.query<{ action: string }>('SELECT action FROM audit_log ORDER BY id')
  return rows.map((r) => r.action)
}

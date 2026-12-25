import { record } from './audit.ts'
import type { Config } from './config.ts'
import { createSchema, type Database } from './db.ts'
import { hashPassword } from './password.ts'
import { insertUser, lockAdmins } from './users.ts'

/** Creates the tables and, if there are no users yet, the first administrator. */
export async function prepare(db: Database, config: Config): Promise<'ready' | 'admin-created' | 'admin-needed'> {
  await createSchema(db)
  return db.transaction(async (tx) => {
    await lockAdmins(tx)
    const { rows } = await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM users')
    if (rows[0]!.n > 0) return 'ready'
    if (!config.ADMIN_EMAIL || !config.ADMIN_PASSWORD) return 'admin-needed'
    const passwordHash = await hashPassword(config.ADMIN_PASSWORD)
    await insertUser(tx, { name: 'Administrator', email: config.ADMIN_EMAIL, role: 'admin', passwordHash })
    await record(tx, null, { actor: 'setup', action: 'user_created', target: config.ADMIN_EMAIL, detail: { role: 'admin' } })
    return 'admin-created'
  })
}

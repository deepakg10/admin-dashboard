/** Adds made-up users and activity: npm run demo. The demo users cannot sign in. */
import { pathToFileURL } from 'node:url'
import { loadConfig } from './config.ts'
import { connect, createSchema, type Database } from './db.ts'

const FIRST = ['Asha', 'Vikram', 'Meera', 'Daniel', 'Sofia', 'Kenji', 'Amara', 'Lucas', 'Fatima', 'Noah', 'Ingrid', 'Mateo']
const LAST = ['Rao', 'Iyer', 'Okafor', 'Silva', 'Tanaka', 'Haddad', 'Berg', 'Moreau']
const DAY = 86_400_000

export async function addDemo(db: Database, now = Date.now()): Promise<number> {
  let seed = 11
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647 // same data every time
  return db.transaction(async (tx) => {
    let added = 0
    for (let i = 0; i < 48; i++) {
      const name = `${FIRST[i % FIRST.length]} ${LAST[(i * 5 + Math.floor(i / 12)) % LAST.length]}`
      const email = `${name.toLowerCase().replace(' ', '.')}.${i}@example.com`
      const created = new Date(now - Math.floor(random() ** 1.6 * 84 * DAY))
      const role = i % 12 === 0 ? 'manager' : 'viewer'
      const result = await tx.query(
        `INSERT INTO users (name, email, role, active, password_hash, created_at, last_login_at)
         VALUES ($1, $2, $3, $4, 'no-login', $5, $6) ON CONFLICT (email) DO NOTHING`,
        [name, email, role, i % 9 !== 4, created, new Date(now - random() * 40 * DAY)],
      )
      if (!result.count) continue
      added++
      const visits = Math.floor(random() * 9)
      for (let v = 0; v < visits; v++) {
        await tx.query("INSERT INTO audit_log (at, actor, action, ip) VALUES ($1, $2, 'login', '192.0.2.10')", [
          new Date(now - random() * 30 * DAY),
          email,
        ])
      }
    }
    return added
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = connect(loadConfig().DATABASE_URL)
  await createSchema(db)
  console.log(`Added ${await addDemo(db)} demo users.`)
  await db.close()
}

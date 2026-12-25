import { createApp } from './app.ts'
import { loadConfig } from './config.ts'
import { connect } from './db.ts'
import { prepare } from './setup.ts'

try {
  const config = loadConfig()
  const db = connect(config.DATABASE_URL)
  const state = await prepare(db, config)
  if (state === 'admin-needed') {
    throw new Error('There are no users yet. Set ADMIN_EMAIL and ADMIN_PASSWORD, then start again.')
  }
  if (state === 'admin-created') console.log(`Created the administrator ${config.ADMIN_EMAIL}.`)

  const server = createApp(config, db).listen(config.PORT, (error) => {
    if (error) throw error
    console.log(`Dashboard is running at http://localhost:${config.PORT}`)
  })
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => server.close(() => void db.close().then(() => process.exit(0))))
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}

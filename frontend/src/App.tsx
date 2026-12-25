import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Activity } from './Activity'
import { api, ApiError, type Me } from './api'
import { Overview } from './Overview'
import { Dialog } from './parts'
import { Users } from './Users'

const PAGES = [
  { id: 'overview', title: 'Overview', permission: 'analytics:read' },
  { id: 'users', title: 'Users', permission: 'users:read' },
  { id: 'activity', title: 'Activity log', permission: 'audit:read' },
] as const

function Login({ onDone }: { onDone: () => void }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    try {
      await api.login(String(form.get('email')), String(form.get('password')))
      onDone()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <main className="login">
      <h1>Admin dashboard</h1>
      <form onSubmit={submit}>
        <label>Email<input name="email" type="email" autoComplete="username" required autoFocus /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p role="alert" className="error">{error}</p>}
        <button disabled={busy}>Sign in</button>
      </form>
    </main>
  )
}

function PasswordDialog({ onClose }: { onClose: () => void }) {
  const [message, setMessage] = useState('')
  const [done, setDone] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    if (form.get('password') !== form.get('repeat')) return setMessage('The two new passwords are different.')
    try {
      await api.changePassword(String(form.get('current')), String(form.get('password')))
      setDone(true)
    } catch (e) {
      setMessage((e as Error).message)
    }
  }
  return (
    <Dialog title="Change password" onClose={onClose}>
      {done ? (
        <><p>Password changed. Your other devices were signed out.</p><div className="buttons"><button onClick={onClose}>Close</button></div></>
      ) : (
        <form onSubmit={submit}>
          <label>Current password<input name="current" type="password" autoComplete="current-password" required /></label>
          <label>New password (at least 12 characters)<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={200} required /></label>
          <label>Repeat new password<input name="repeat" type="password" autoComplete="new-password" required /></label>
          {message && <p role="alert" className="error">{message}</p>}
          <div className="buttons"><button>Change password</button><button type="button" className="quiet" onClick={onClose}>Cancel</button></div>
        </form>
      )}
    </Dialog>
  )
}

export default function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined)
  const [page, setPage] = useState<string>('overview')
  const [error, setError] = useState('')
  const [changing, setChanging] = useState(false)

  const load = useCallback(() => {
    api.me().then(
      (user) => { setMe(user); setPage('overview') },
      (e) => (e instanceof ApiError && e.status === 401 ? setMe(null) : setError(e.message)),
    )
  }, [])
  useEffect(load, [load])

  if (error) return <p role="alert" className="error page-error">{error}</p>
  if (me === undefined) return null
  if (me === null) return <Login onDone={load} />

  // Hiding a page here is only for convenience. The server checks every request.
  const pages = PAGES.filter((p) => me.permissions.includes(p.permission))
  return (
    <div className="shell">
      <aside>
        <p className="brand">Admin dashboard</p>
        <nav aria-label="Main">
          {pages.map((p) => (
            <button key={p.id} aria-current={page === p.id ? 'page' : undefined} onClick={() => setPage(p.id)}>{p.title}</button>
          ))}
        </nav>
        <div className="account">
          <p>{me.name}<small>{me.role}</small></p>
          <button onClick={() => setChanging(true)}>Change password</button>
          <button onClick={async () => { await api.logout().catch(() => {}); setMe(null) }}>Sign out</button>
        </div>
      </aside>
      <main>
        {page === 'overview' && <Overview />}
        {page === 'users' && <Users me={me} />}
        {page === 'activity' && <Activity />}
      </main>
      {changing && <PasswordDialog onClose={() => setChanging(false)} />}
    </div>
  )
}

import { useState, type FormEvent } from 'react'
import { api, type Me, type User } from './api'
import { Dialog, Pager, useDelayed } from './parts'
import { formatDate } from './text'
import { useLoad } from './useLoad'

export function Users({ me }: { me: Me }) {
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('')
  const [active, setActive] = useState('')
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<User | 'new' | null>(null)
  const [problem, setProblem] = useState('')
  const filter = { search: useDelayed(search), role, active }
  const query = { ...filter, page }
  const { data, error, reload } = useLoad(() => api.users(query), JSON.stringify(query))
  const canWrite = me.permissions.includes('users:write')

  const changeFilter = (set: (v: string) => void) => (e: { target: { value: string } }) => {
    set(e.target.value)
    setPage(1)
  }

  return (
    <>
      <div className="page-head">
        <h1>Users</h1>
        <div className="buttons">
          <button className="quiet" onClick={() => api.download('/users.csv', 'users.csv', filter).then(() => setProblem(''), (e) => setProblem(e.message))}>Export CSV</button>
          {canWrite && <button onClick={() => setEditing('new')}>Add user</button>}
        </div>
      </div>
      <div className="filters">
        <input type="search" aria-label="Search users" placeholder="Search name or email" value={search} onChange={changeFilter(setSearch)} />
        <select aria-label="Role" value={role} onChange={changeFilter(setRole)}>
          <option value="">All roles</option><option value="admin">Admin</option><option value="manager">Manager</option><option value="viewer">Viewer</option>
        </select>
        <select aria-label="Access" value={active} onChange={changeFilter(setActive)}>
          <option value="">Active and blocked</option><option value="true">Active</option><option value="false">Blocked</option>
        </select>
      </div>
      {(error || problem) && <p role="alert" className="error">{error || problem}</p>}
      {data && (
        <>
          <div className="table-wrap">
            <table className="users">
              <thead><tr><th>Name</th><th>Role</th><th>Access</th><th>Added</th><th>Last login</th>{canWrite && <th><span className="hidden">Actions</span></th>}</tr></thead>
              <tbody>
                {data.users.map((u) => (
                  <tr key={u.id} className={u.active ? undefined : 'blocked'}>
                    <td><strong>{u.name}</strong><small>{u.email}</small></td>
                    <td className="role">{u.role}</td>
                    <td>{u.active ? 'Active' : 'Blocked'}</td>
                    <td>{formatDate(u.created_at)}</td>
                    <td>{formatDate(u.last_login_at)}</td>
                    {canWrite && <td><button className="quiet small" aria-label={`Edit ${u.name}`} onClick={() => setEditing(u)}>Edit</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.total === 0 && <p className="muted">No users match these filters.</p>}
          <Pager {...data} onPage={setPage} />
        </>
      )}
      {editing && (
        <UserDialog
          user={editing === 'new' ? null : editing}
          isMe={editing !== 'new' && editing.id === me.id}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); reload() }}
        />
      )}
    </>
  )
}

interface DialogProps {
  user: User | null
  isMe: boolean
  onClose: () => void
  onSaved: () => void
}

function UserDialog({ user, isMe, onClose, onSaved }: DialogProps) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await action()
      onSaved()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const data: Record<string, unknown> = { name: form.get('name'), email: form.get('email') }
    if (!isMe) data.role = form.get('role')
    if (form.get('password')) data.password = form.get('password')
    if (user && !isMe) data.active = form.get('active') === 'on'
    void run(() => (user ? api.changeUser(user.id, data) : api.addUser(data)))
  }

  return (
    <Dialog title={user ? `Edit ${user.name}` : 'Add user'} onClose={onClose}>
      <form onSubmit={submit}>
        <label>Name<input name="name" required maxLength={100} defaultValue={user?.name} /></label>
        <label>Email<input name="email" type="email" required maxLength={254} defaultValue={user?.email} /></label>
        {isMe ? (
          <p className="muted">Another administrator has to change your role or access.</p>
        ) : (
          <>
            <label>
              Role
              <select name="role" defaultValue={user?.role ?? 'viewer'}>
                <option value="viewer">Viewer: overview only</option>
                <option value="manager">Manager: overview, user list and export</option>
                <option value="admin">Admin: everything</option>
              </select>
            </label>
            <label>
              {user ? 'New password (leave empty to keep the current one)' : 'Password (at least 12 characters)'}
              <input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={200} required={!user} />
            </label>
            {user && <label className="check"><input name="active" type="checkbox" defaultChecked={user.active} />Can sign in</label>}
          </>
        )}
        {error && <p role="alert" className="error">{error}</p>}
        {confirming ? (
          <div className="buttons">
            <span>Delete this account? This cannot be undone.</span>
            <button type="button" className="danger" disabled={busy} onClick={() => run(() => api.deleteUser(user!.id))}>Delete account</button>
            <button type="button" className="quiet" onClick={() => setConfirming(false)}>Keep</button>
          </div>
        ) : (
          <div className="buttons">
            <button disabled={busy}>{user ? 'Save changes' : 'Add user'}</button>
            <button type="button" className="quiet" onClick={onClose}>Cancel</button>
            {user && !isMe && <button type="button" className="quiet push" onClick={() => setConfirming(true)}>Delete</button>}
          </div>
        )}
      </form>
    </Dialog>
  )
}

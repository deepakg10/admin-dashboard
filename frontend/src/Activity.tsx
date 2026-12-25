import { useState } from 'react'
import { api, type AuditEvent } from './api'
import { Pager, useDelayed } from './parts'
import { ACTION_NAMES, describe, formatDate, formatTime } from './text'
import { useLoad } from './useLoad'

const LOUD = ['login_failed', 'user_deleted']

export function Activity() {
  const [search, setSearch] = useState('')
  const [action, setAction] = useState('')
  const [page, setPage] = useState(1)
  const [problem, setProblem] = useState('')
  const filter = { search: useDelayed(search), action }
  const query = { ...filter, page }
  const { data, error } = useLoad(() => api.audit(query), JSON.stringify(query))

  const days: { day: string; events: AuditEvent[] }[] = []
  for (const event of data?.events ?? []) {
    const day = formatDate(event.at)
    if (days.at(-1)?.day !== day) days.push({ day, events: [] })
    days.at(-1)!.events.push(event)
  }

  return (
    <>
      <div className="page-head">
        <h1>Activity log</h1>
        <button className="quiet" onClick={() => api.download('/audit.csv', 'activity-log.csv', filter).then(() => setProblem(''), (e) => setProblem(e.message))}>Export CSV</button>
      </div>
      <div className="filters">
        <input type="search" aria-label="Search the log" placeholder="Search by email" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
        <select aria-label="Action" value={action} onChange={(e) => { setAction(e.target.value); setPage(1) }}>
          <option value="">All actions</option>
          {Object.entries(ACTION_NAMES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select>
      </div>
      {(error || problem) && <p role="alert" className="error">{error || problem}</p>}
      <div className="ledger">
        {days.map(({ day, events }) => (
          <section key={day}>
            <h2>{day}</h2>
            <ol>
              {events.map((e) => (
                <li key={e.id} className={LOUD.includes(e.action) ? 'loud' : undefined}>
                  <time dateTime={e.at}>{formatTime(e.at)}</time>
                  <p><strong>{e.actor}</strong> {describe(e)}</p>
                  {e.ip && <small>{e.ip}</small>}
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
      {data?.total === 0 && <p className="muted">No activity matches these filters.</p>}
      {data && <Pager {...data} onPage={setPage} />}
    </>
  )
}

import { api } from './api'
import { ColumnChart } from './ColumnChart'
import { useLoad } from './useLoad'

const NAMES = { admin: 'Administrators', manager: 'Managers', viewer: 'Viewers' }

export function Overview() {
  const { data, error } = useLoad(api.analytics, 'analytics')
  if (error) return <p role="alert" className="error">{error}</p>
  if (!data) return null
  const { totals, roles } = data
  const most = Math.max(1, ...roles.map((r) => r.count))

  return (
    <>
      <h1>Overview</h1>
      <p className="lead">
        {totals.users} {totals.users === 1 ? 'person has' : 'people have'} an account and {totals.seen_30d} signed in during the last 30 days.
        {totals.users > totals.active && ` ${totals.users - totals.active} accounts are blocked.`}
        {totals.failed_logins_24h > 0 && <strong> {totals.failed_logins_24h} failed {totals.failed_logins_24h === 1 ? 'login' : 'logins'} since yesterday.</strong>}
      </p>
      <div className="charts">
        <ColumnChart title="Logins per day" points={data.logins} unit={['login', 'logins']} />
        <ColumnChart title="New users per week" points={data.signups} unit={['new user', 'new users']} period="Week of " />
      </div>
      <section className="roles">
        <h2>Accounts by role</h2>
        <dl>
          {roles.map((r) => (
            <div key={r.role}>
              <dt>{NAMES[r.role]}</dt>
              <dd><span className="bar" style={{ width: `${(r.count / most) * 85}%` }} />{r.count}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  )
}

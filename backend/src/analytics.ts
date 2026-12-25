import type { Queryable } from './db.ts'

interface Point {
  day: string
  count: number
}

/** All days are UTC. Days without events are included with a count of 0. */
export async function analytics(db: Queryable) {
  const totals = await db.query<{ users: number; active: number; seen_30d: number; failed_logins_24h: number }>(
    `SELECT count(*)::int AS users,
       count(*) FILTER (WHERE active)::int AS active,
       count(*) FILTER (WHERE last_login_at > now() - interval '30 days')::int AS seen_30d,
       (SELECT count(*)::int FROM audit_log WHERE action = 'login_failed' AND at > now() - interval '24 hours')
         AS failed_logins_24h
     FROM users`,
  )
  const roles = await db.query<{ role: string; count: number }>(
    `SELECT r.role, count(u.id)::int AS count
     FROM unnest(ARRAY['admin', 'manager', 'viewer']) WITH ORDINALITY AS r(role, position)
     LEFT JOIN users u ON u.role = r.role GROUP BY r.role, r.position ORDER BY r.position`,
  )
  const logins = await db.query<Point>(
    `SELECT to_char(d, 'YYYY-MM-DD') AS day, count(a.id)::int AS count
     FROM generate_series((now() AT TIME ZONE 'UTC')::date - 29, (now() AT TIME ZONE 'UTC')::date, interval '1 day') AS d
     LEFT JOIN audit_log a ON a.action = 'login' AND a.at >= d AT TIME ZONE 'UTC'
       AND a.at < (d + interval '1 day') AT TIME ZONE 'UTC'
     GROUP BY d ORDER BY d`,
  )
  const signups = await db.query<Point>(
    `SELECT to_char(w, 'YYYY-MM-DD') AS day, count(u.id)::int AS count
     FROM generate_series(date_trunc('week', now() AT TIME ZONE 'UTC') - interval '11 weeks',
       date_trunc('week', now() AT TIME ZONE 'UTC'), interval '1 week') AS w
     LEFT JOIN users u ON u.created_at >= w AT TIME ZONE 'UTC'
       AND u.created_at < (w + interval '1 week') AT TIME ZONE 'UTC'
     GROUP BY w ORDER BY w`,
  )
  return { totals: totals.rows[0]!, roles: roles.rows, logins: logins.rows, signups: signups.rows }
}

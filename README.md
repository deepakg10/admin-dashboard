# Admin Dashboard

A dashboard for managing user accounts, with roles, charts, a permanent activity log and CSV export.

![The overview page with charts of logins and new users](docs/overview.png)

![The user list with the edit window open](docs/users.png)

*The pictures show the made-up demo data.*

## What it does

| Role | Overview | User list and export | Change users | Activity log |
|---|---|---|---|---|
| Viewer | Yes | No | No | No |
| Manager | Yes | Yes | No | No |
| Admin | Yes | Yes | Yes | Yes |

- Charts of logins per day, new users per week and accounts by role.
- Search, filters and pages in the user list.
- An activity log in plain sentences, with who changed what and when.

**Stack:** Node.js, Express, PostgreSQL, React, TypeScript, Vite

## Set up with Docker

Copy `.env.example` to `.env`, fill in all three values, then run:

```bash
docker compose up --build
```

Open http://localhost:3000 and sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

## Set up without Docker

You need **Node.js 22.18 or newer** and **PostgreSQL 14 or newer**.

**1. Create a database.** Run this in `psql` as the PostgreSQL administrator, with your own password:

```sql
CREATE ROLE dashboard LOGIN PASSWORD 'change-this';
CREATE DATABASE dashboard OWNER dashboard;
```

**2. Build the web page** (from the project folder)

```bash
cd frontend
npm ci
npm run build
cd ..
```

**3. Install the server**

```bash
cd backend
npm ci
cp .env.example .env
```

On Windows, use `copy .env.example .env` for the last line.

**4. Fill in `backend/.env`.** Set the database password in `DATABASE_URL`, and set `ADMIN_EMAIL` and `ADMIN_PASSWORD` for the first account.

**5. Start it**

```bash
npm start
```

Open http://localhost:3000. The tables are created on the first start. After that, remove `ADMIN_PASSWORD` from the file.

To see filled charts, run `npm run demo` once. It adds 48 made-up users who cannot sign in.

### While changing the code

Run `npm run dev` in `backend` and in `frontend`, in two terminals. Then open the address that Vite prints. It passes API calls on to port 3000.

## Tests

| Part | Tests | Command |
|---|---|---|
| Server | 50 (93% line coverage) | `cd backend`, `npm test` |
| Web page | 14 | `cd frontend`, `npm test` |

The server tests need no setup, because they run PostgreSQL inside the test process ([PGlite](https://pglite.dev)). To test with a real server, set `TEST_DATABASE_URL` to an **empty test database**. The tests delete everything in it.

GitHub Actions runs the tests both ways on every push, together with a type check, a check for known vulnerabilities and a Docker build.

## Settings

Set these in `backend/.env`.

| Name | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | none | Required. `postgresql://user:password@host:5432/database` |
| `PORT` | `3000` | Port of the server |
| `SESSION_HOURS` | `12` | How long a login lasts |
| `COOKIE_SECURE` | `false` | Set to `true` with HTTPS |
| `TRUST_PROXY` | `0` | Number of reverse proxies in front of the server |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | empty | First account. Used only while there are no users |

## API

Everything except `health` and `login` needs the session cookie. Requests that change something also need the header `X-Requested-With: app`.

| Request | Purpose | Lowest role |
|---|---|---|
| `GET /api/health`, `POST /api/login` | Status, sign in | None |
| `GET /api/me`, `POST /api/me/password`, `POST /api/logout` | Own account | Viewer |
| `GET /api/analytics` | Numbers for the charts | Viewer |
| `GET /api/users`, `GET /api/users.csv` | List, export | Manager |
| `POST /api/users`, `PATCH /api/users/<id>`, `DELETE /api/users/<id>` | Add, change, delete | Admin |
| `GET /api/audit`, `GET /api/audit.csv` | Activity log | Admin |

## Security

- The server checks the role on every request. Role changes and blocks apply at once.
- Passwords are hashed with scrypt. Changing one signs out the other devices.
- Wrong password, unknown user and blocked user get the same answer. Failed logins are limited per address and per account.
- The database itself refuses to change or delete activity log entries. A database owner could still remove that protection.
- Administrators cannot remove their own access, so at least one always remains.
- CSV exports cannot run formulas in a spreadsheet, and each export is logged.
- All SQL uses parameters, all input is validated, and Helmet sets the security headers.

If other people should reach it, put it behind a reverse proxy that provides HTTPS, and set `COOKIE_SECURE=true` and `TRUST_PROXY=1`.

## Project layout

```
backend/src/
  app.ts        API routes
  auth.ts       roles, permissions and sessions
  users.ts      user queries and input rules
  audit.ts      activity log
  analytics.ts  numbers for the charts
  password.ts   hashing
  csv.ts        safe CSV export
  db.ts         connection and tables
frontend/src/   web page and its tests
```

## Limits

- There is no "forgot password" email. An administrator sets a new password.
- Login limits are kept in memory, so they start again when the server restarts.

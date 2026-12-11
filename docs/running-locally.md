# Running the app locally

The app is one Next.js project. There is no database or backend to start in Step 1.

## Start

```bash
npm install     # first time only
npm run dev     # http://localhost:3000
```

Use `localhost`, not `127.0.0.1`.

## What you can do

| Where | What |
|---|---|
| Gear button, bottom-left of every page | switch demo account, reset sample data, open the mock mailbox |
| http://localhost:3000/dev/mailbox | every email and SMS the app would send (verification links, password resets, reminders) |
| http://localhost:3000/login | log in; the "Prototype" section lists demo accounts (password `Demo@12345`) |

Your changes (signing up, buying, progress) are saved in this browser only. Use **Reset sample data** to start over, or clear the site's data in the browser.

## API mode with the in-memory database

To run against the real backend without Supabase:

```bash
NEXT_PUBLIC_MODE=api DATABASE_URL=pglite://memory PGLITE_SEED=sample npm run dev
```

`PGLITE_SEED=sample` loads the demo accounts and courses (password `Demo@12345`), so the admin and studio screens have data; leave it out for an empty database. Data is lost when the server stops. Videos are YouTube links (paste one in the lesson editor; YouTube's public sample `https://youtu.be/M7lc1UVf-VE` works for testing). Sample lessons without a link show "No video yet".

## Local copy of production

`npm run dev` uses a local copy of the production database when `.env.development.local` exists (git-ignored; Next.js reads it on top of `.env.local`, for `npm run dev` only). The copy is the database `shodhcoach` in the PostgreSQL 18 installed on this Mac (`/Library/PostgreSQL/18`, port 5432, user `postgres`). It runs as a background service and starts with the Mac; in pgAdmin it is under **PostgreSQL 18 → Databases → shodhcoach**. That file also sets email, video and payments to the mock providers, because the copy holds real users' email addresses.

- Use production again: delete `.env.development.local`.
- The `npm run db:*` scripts still read only `.env.local`, so **they act on production**, not on the copy.
- Videos are YouTube links, so they play locally as on the live site (internet access needed).
- Production runs PostgreSQL 17; the app uses nothing that differs in 18.

Refresh the copy from production (reads production, replaces the local data). Use plain SQL (`-Fp`): the `pg_dump` 18 in this install writes column options (`pg_attver`) that the server refuses in a custom-format restore. `PGPASSWORD` is the local `postgres` password.

```bash
B=/Library/PostgreSQL/18/bin
set -a; source .env.local; set +a
PGPASSWORD="$DB_PASSWORD" $B/pg_dump "host=aws-0-ap-southeast-1.pooler.supabase.com port=5432 user=postgres.tdacaxxprkynwwmzzqza dbname=postgres sslmode=require" --schema=public --schema=drizzle --no-owner --no-privileges -Fp -f /tmp/prod.sql
grep -v "SET (pg_attver" /tmp/prod.sql > /tmp/prod-clean.sql
export PGPASSWORD=<local postgres password>
$B/psql -h localhost -U postgres -d postgres -c "drop database if exists shodhcoach with (force)" -c "create database shodhcoach"
$B/psql -h localhost -U postgres -d shodhcoach -c "create schema extensions; create extension pg_trgm with schema extensions; create extension unaccent with schema extensions; alter database shodhcoach set search_path = \"\$user\", public, extensions;"
$B/psql -h localhost -U postgres -d shodhcoach -q -f /tmp/prod-clean.sql
rm /tmp/prod.sql /tmp/prod-clean.sql
```

The load reports one harmless error ("schema public already exists").

## Checks

```bash
npm run check   # lint + typecheck + unit tests + production build
npm run e2e     # browser smoke test: needs `npm run dev` running and Google Chrome installed
npm run e2e:api # browser test of API mode (starts its own server on port 3100 with the in-memory database)
BASE=http://localhost:3000 npm run e2e:audit   # CSP violations and accessibility (WCAG 2.1 AA) on 29 pages
```

Google sign-in in API mode: without `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` the button opens the development account chooser; with them it goes to Google (add `http://localhost:3000/api/auth/google/callback` as a redirect URI on the OAuth client).

Set `CHROME_PATH` if Chrome is not at `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`. A failing e2e run writes screenshots to `test-results/`.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Page shows old sample data after an update | the seed version changed; use **Reset sample data**, or clear site data |
| Port 3000 busy | stop the other process, or run `PORT=3001 npm run dev` |
| The page reloads over and over | the dev server's cache is stale (it happens after `npm run build` or `npm run check`, or after switching `NEXT_PUBLIC_MODE`, while a tab is open). Stop the dev server, run `rm -rf .next`, start it again, then reload the tab. Avoid running a build while `npm run dev` is running. |
| A page loads blank for a second | the app is loading your saved data; this is expected on first paint |
| `npm run e2e` cannot find Chrome | set `CHROME_PATH` |

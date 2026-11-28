# Runbook: load test

**Targets (BRD):** API responses under 500 ms at the 95th percentile under normal load (NFR-02); 500 concurrent users at launch (NFR-04); launch-day spikes of 10x (NFR-05).
**Script:** `scripts/load-test.mjs` (`npm run load-test -- --url ... --users ... --duration ...`). Virtual users browse as visitors (catalogue, search, home page, health) or as logged-in learners (my learning, account, support, orders), with 0.5 to 2 s of think time. It prints p50/p95/p99 per endpoint and fails if the overall p95 is 500 ms or more or any request errors.

## How to run it

Run only against a local server or a staging deployment, never production: it logs in demo accounts and sends its own `x-forwarded-for` per user so per-network rate limits do not skew the numbers.

Local production build (what B7 did):

1. A scratch PostgreSQL (for example `initdb` into a temporary folder and `pg_ctl -o "-p 55432" start`), then `DATABASE_DIRECT_URL=postgresql://postgres@localhost:55432/postgres` with `node node_modules/drizzle-kit/bin.cjs migrate` and `node --import tsx scripts/seed.mts`.
2. One account per virtual learner (the concurrent-session limit signs out a demo account shared by many users), copied from the demo learner:
   ```sql
   insert into users (id, email, password_hash, full_name, roles, status, email_verified, onboarded, policies_accepted, notif_prefs, created_at)
   select 'lt-' || g, 'loadtest' || g || '@example.in', u.password_hash, 'Load Tester ' || g, u.roles, 'active', true, true, true, u.notif_prefs, now()
   from users u, generate_series(1, 300) g where u.email = 'priya@demo.shodhcoach.in';
   insert into enrolments (user_id, course_id, source, order_id, starts_at, expires_at, status)
   select 'lt-' || g, e.course_id, e.source, e.order_id, e.starts_at, e.expires_at, e.status
   from enrolments e join users u on u.id = e.user_id, generate_series(1, 300) g where u.email = 'priya@demo.shodhcoach.in';
   ```
3. `NEXT_PUBLIC_MODE=api NEXT_DIST_DIR=.next-load npx next build`, then start it with `NODE_ENV=production DATABASE_URL=<scratch url> APP_URL=http://localhost:3100 NEXT_DIST_DIR=.next-load npx next start -p 3100`.
4. `npm run load-test -- --url http://localhost:3100 --users 500 --duration 90 --learner-prefix loadtest`.
5. Stop the server and the scratch database; delete `.next-load`.

Staging: the same, with a staging Supabase project and a Vercel preview that has `NEXT_PUBLIC_MODE=api`. Staging numbers include the network to Supabase and Vercel's scaling, so they are the ones that count for launch.

## Results

**28 Nov 2026, local production build** (one `next start` process on an Apple Silicon laptop, PostgreSQL 18 on the same machine, sample data plus 300 learner accounts, pool of 3 connections):

| Run | Requests | Rate | Overall p95 | Slowest endpoint p95 | Errors |
|---|---|---|---|---|---|
| 100 users, 60 s, think time | 4,455 | 72/s | 6 ms | `/api/auth/login` 30 ms | 0 |
| **500 users, 90 s, think time (NFR-04)** | 33,224 | 361/s | **4 ms** | `/api/auth/login` 18 ms; `/api/me/learning` 5 ms | 0 |
| 200 users, 30 s, no think time (stress) | 98,179 | 3,267/s | 263 ms | `/api/me/learning` 356 ms; login 540 ms | 0 |
| same stress, pool of 10 | 93,095 | 3,099/s | 246 ms | `/api/me/learning` 320 ms | 0 |

Findings:
- 500 concurrent users use about a tenth of one instance; NFR-02 holds with a wide margin locally.
- Under stress the single Node process runs out of CPU first; a bigger pool hardly helps, so the default stays 3 (`DB_POOL_MAX`). On Vercel, more instances start under load; the limit to watch there is connections to the Supabase pooler (instances x pool size).
- Search is rate-limited per network (60 a minute); under the stress run it answered 429 as designed.
- `/api/public` is served from memory with an ETag. Its browser cache header was changed in B7 (`no-cache` for browsers, 60 s only on Vercel's CDN) after Chrome was seen hanging on a stale-while-revalidate copy.

**Still to do:** the same 500-user run against staging (Vercel plus Supabase in Mumbai) before launch.

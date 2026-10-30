# Build progress and how to resume

**Last updated:** 30 Oct 2026
**Working branch:** `develop` (the trunk). The old `module/*` branches are stale backups from the retired Foreman agent; ignore or delete them.
**Model and plan:** Claude Sonnet 5.5 on a Pro plan (limits are tight, so work one module at a time and commit often).

## Resume here

**Current task: Module 02 (identity and access). Backend is about 60% written and committed as a lint-clean WIP commit. It has no tests of its own yet. The frontend part hasn't started.**

First steps of the next session:

1. Read this file, then `docs/modules/phase-1a-mvp/02-identity-access.md` (the spec).
2. `git status` on `develop` should be clean; the module 02 files listed below are in the WIP commit.
3. Start the services if they aren't running: `make services` (Docker/OrbStack must be open; if `docker` isn't found: `export PATH="$HOME/.orbstack/bin:/opt/homebrew/bin:$PATH"`). Local run steps: [`running-locally.md`](running-locally.md).
4. Do "Remaining work for module 02" below in order, run `make lint` and `make test`, then commit.

## Update SOP: do this whenever work stops

**This is mandatory.** The next session starts with no memory, so this file is the only handover. Update it **before** your final message whenever you stop, pause or hand back work. Don't wait to be asked.

**When it applies**

- the user says stop, wait, pause or "that's enough for now"
- you finish a module, or reach a natural stopping point in one
- you are about to end a turn with work still unfinished
- you finish a checklist step, or any step that took a long time (update as you go, not only at the end, because a plan usage limit can end a session without warning)

**Steps**

1. **Check the facts first; never write from memory.** Run `git status` and `git log --oneline -5`; run `make lint` and `make test` if code changed (or note "not run"); run `cd api && uv run alembic current` if migrations changed; check which servers are running (`pgrep -fl "uvicorn|vite"`).
2. **Update the "Resume here" block:** the current task, how far along it is, and the first thing to do next.
3. **Update the module status table:** change the status and note the commit for anything finished.
4. **Update the current module's detail:** the file-by-file table (written / tested / committed), then tick off or delete finished checklist items and add any new ones. Keep the checklist ordered so item 1 is always the next action.
5. **Record decisions:** add new ones to the decisions table, marked **built** (in the code) or **planned** (still to implement). Deviations from the module guide always go here, with the reason.
6. **State honestly what is untested or uncommitted.** Never write "done" for code that hasn't been run. If a check couldn't be run, say which one and why.
7. **Update environment notes and open items:** running servers, database migration state, anything waiting on the founder (accounts, keys, approvals, decisions).
8. **Set "Last updated"** to today's date.
9. **Commit rule:** commits still happen only when the founder asks (see CLAUDE.md). Say plainly in the file and in your final message what is uncommitted, and offer to commit.
10. **Tell the founder in one line** that this file was updated and what the first step is when work resumes.

If this file and the code disagree, trust the code and fix the file.

## Module status

| # | Module | Status | Notes |
|---|---|---|---|
| 00 | Foundation | **done**, merged | API/web skeletons, Docker services (Postgres 5433, Redis, Mailpit, MinIO), CI, health check |
| 01 | Frontend shell | **done**, committed (`3d0e382`) | Layouts, routing, auth guards, UI components, i18n, placeholder pages. Verified in a browser |
| 02 | Identity and access | **in progress** | See below |
| 04 | Catalogue and public site | not started | |
| 05 | Course builder and video | not started | |
| 06 | Learning and progress | not started | |
| 10 | Notifications | not started | Replaces the mail seam from module 02 |
| 07 | Commerce and checkout | not started | |
| 03 | Profile and roadmap | not started | |
| 08 | Assessments and certificates | not started | |
| 09 | Live sessions | not started | |
| 11 | Admin back office | not started | |
| 12 | Testing and QA | not started | |
| 13 | Deployment | not started | Needs the founder: AWS, Razorpay KYC |

Build order for the rest of Phase 1a: 02, 04, 05, 06, 10, 07, 03, 08, 09, 11, 12, 13. Phases 1b and 2 follow ([`modules/README.md`](modules/README.md)).

Realistic goal on a Pro plan: a launchable "sell and stream courses" slice: 02, 04, 05, 06, 07, minimal 08, 13.

## Module 02: what exists

All under `api/`, committed as a WIP commit. Verified so far: every module imports, migration `0002` applies cleanly to the test database, `ruff check` and `ruff format --check` pass, and the 12 existing tests still pass. None of the new code has tests of its own yet, and none of it is wired into the app.

| File | State |
|---|---|
| `pyproject.toml`, `uv.lock` | `email-validator` added |
| `app/core/config.py` | added `MAX_CONCURRENT_SESSIONS`, `SESSION_TTL_DAYS`, `POLICY_VERSION`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_NAME`, `SMTP_HOST`, `SMTP_PORT` |
| `app/core/errors.py` | `AppError` and `error_response` accept `headers` (for `Retry-After`) |
| `app/core/security.py` | argon2 hash/verify (dummy-hash timing equalisation), password policy, signed tokens, random tokens |
| `app/core/ratelimit.py` | `check_rate_limit` (Redis fixed window) and `rate_limit_ip` dependency; 429 with `Retry-After` |
| `app/core/csrf.py` | double-submit middleware; issues `oa_csrf` on the first response when the cookie is missing; exempts `/api/webhooks/*`; `set_csrf_cookie` helper |
| `app/modules/identity/permissions.py` | permission constants, seeded roles and role-permission map |
| `app/modules/identity/models.py` | User, Role, Permission, AuthIdentity, PasswordResetToken, Consent, AccountRequest, AuditLog. `User.roles` is lazy on purpose (see access cache) |
| `alembic/versions/..._0002_identity_and_access.py` | generated and reviewed; **not applied** to the dev DB (still at `0001`) |
| `app/modules/identity/access.py` | roles/permissions cached in Redis (`perm:{user_id}`, 5 min); `clear_access_cache` |
| `app/modules/identity/sessions.py` | Redis sessions, concurrent-session eviction, sliding TTL, cookie helpers, `public_id` |
| `app/modules/identity/audit.py` | `audit.record(...)` |
| `app/modules/identity/mail.py` | mail seam, see "Mail" below |
| `app/modules/identity/schemas.py` | all request/response models |
| `app/modules/identity/service.py` | signup, verify, login with lockout, reset, change password/email, profile, consents, account requests, grant/revoke role, Google find/link/create |
| `app/modules/identity/common_passwords.txt` | **starter list** (about 150 entries). Replace its contents with the 10+ character lines of a larger public list (e.g. SecLists 10k) before launch |

**Lint state:** clean. Keep it clean: run `cd api && uv run ruff format app && uv run ruff check . ` before every commit.

## Remaining work for module 02 (in order)

1. **`app/core/deps.py`:** `current_user_optional`, `current_user` (401), `verified_user` (403 `email_not_verified`), `require_permission(*codes)` (uses `access.load_access`; 403 `forbidden`). Blocked or deleted users get their session destroyed and are treated as logged out.
2. **Routers:**
   - `identity/router.py`: `/api/auth/*`: signup, verify-email, resend-verification, login, logout (idempotent 204), logout-all, me (200 `null` when logged out), forgot-password, reset-password, csrf, and the two Google routes.
   - `identity/me_router.py`: `/api/me/*`: patch profile, change-password, change-email, sessions (list/delete), consents (get/put), accept-policies, account-requests (get/post).
   - Rate limits: login 10/15 min per IP and 5/15 min per email; signup 5/h per IP; forgot-password and resend-verification 3/h per email. Per-email limits call `check_rate_limit` inside the handler (a dependency can't read the body).
3. **`identity/google.py`:** Authlib OAuth client (scopes `openid email profile`). Redirect URI is `{APP_BASE_URL}/api/auth/google/callback`. Needs Starlette `SessionMiddleware` (cookie `oa_oauth`, 10 min) for the OAuth state and `next`. `next` must be a relative path (reject `//`, schemes, backslashes). New Google users go to `/onboarding/consent?next=...`. Route returns 503 `google_not_configured` when `GOOGLE_CLIENT_ID` is empty. Run blocking DB work with `run_in_threadpool`.
4. **`app/main.py`:** add `CSRFMiddleware` (order: RequestID outermost, then Maintenance, then CSRF) and `SessionMiddleware`; include both routers under `/api`.
5. **Seed (`app/seed.py` `SEEDERS`):** sync permissions, roles and role-permissions idempotently (system roles get exactly their listed permissions); create the first super admin from `SEED_ADMIN_EMAIL` with a random password printed once, verified and onboarded. Add `SEED_ADMIN_EMAIL`, `SMTP_*`, `MAX_CONCURRENT_SESSIONS` to `api/.env.example`.
6. **Tests (`api/tests/`):** `conftest.py` needs an autouse fixture that flushes Redis db 15 before each test, a seeded-roles fixture, and a CSRF helper (GET first to receive `oa_csrf`, then send `X-CSRF-Token`). Cover every item in the guide's Tests section:
   - signup rejects missing consents, weak password, duplicate email (case-insensitive)
   - lockout after 10 failures and unlock after 15 minutes (use freezegun and call `service.login` directly; the HTTP rate limit would trip first)
   - third session evicts the oldest when the limit is 2
   - POST without CSRF returns 403; webhook paths exempt
   - `require_permission`: super_admin allowed, learner denied, cache cleared on role change
   - password reset: single use, expires after 1 hour, logs out all sessions
   - Google callback: links an existing verified email, rejects external `next` (monkeypatch Authlib's `authorize_access_token`)
   - rate limiter 429 with `Retry-After`
   - plus: login never reveals whether an email exists; blocked user gets 403
7. **Apply and seed locally:** `make migrate`, then `make seed` (set `SEED_ADMIN_EMAIL` in `api/.env` first).
8. **Regenerate the API client:** `make api-client`, then delete the `AuthPaths` shim in `web/app/lib/auth/me.ts` and call `api` directly. Add `consent_required?: boolean` to the `Me` type.
9. **Frontend** (replace the placeholders in `web/app/routes/`; use the existing UI components, react-hook-form and zod):
    - `signup.tsx`, `login.tsx` (respects `?next=` via `safeNext`), `verify-email.tsx` (calls the API, shows success or an expired link with a resend button), `forgot-password.tsx`, `reset-password.tsx`
    - **`account.tsx`** with tabs: Profile, Security (change password, session list with per-session logout, log out everywhere), Communication (marketing switch), Privacy (data-export and deletion requests with a confirmation step, grievance officer contact)
    - **`onboarding-consent.tsx`** (new): register it in `routes.ts` inside the app layout; update `web/app/lib/auth/guards.ts` to redirect to `/onboarding/consent` when `me.consent_required`
    - unverified-email banner in `routes/app.tsx` with a resend button
    - "Continue with Google" button (a plain link to `/api/auth/google/login?next=...`)
10. **Verify:** `make lint`, `make test`, then run the app and walk the flow in a browser: sign up, find the email in Mailpit (http://localhost:8025), verify, log in, reset password, open a third browser and confirm the oldest session is logged out.
11. **Commit** module 02 and update this file.

Done-when checklist is in the module guide. Google login can't be tested live without `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`; cover the logic with the monkeypatched test and list the live check as a founder task.

## Design decisions made during module 02

Marked **built** where the code already reflects them, **planned** where the next steps must implement them.

| Decision | State | Why |
|---|---|---|
| Sessions are loaded in a dependency, not a middleware (the guide says middleware) | planned | The project is sync everywhere; sync Redis calls in an async middleware would block the event loop |
| Roles and permissions come from a 5-minute Redis cache, so `User.roles` is lazy | built | `/api/auth/me` runs on every page load; keeps it to about one DB query |
| `oa_csrf` is issued on the first response when the cookie is missing | built | The web client copies the cookie into a header, so a first-time visitor's first POST (signup) needs it already |
| Session ids shown to users are a hash (`public_id`), not the cookie value | built | Exposing real ids would defeat the `httpOnly` cookie |
| Change-password keeps the current session and logs out the others | planned | Standard hardening; guide only requires logout-all on reset |
| Change-password and change-email require the current password (skipped for Google-only accounts) | built (service) | Stops a hijacked session from taking over the account |
| Lockout: 10 failures sets a 15-minute lock and resets the counter; locked login returns 429 `login_locked` | built | Matches the guide; counter reset avoids instant re-lock after unlocking |
| Login errors say "Email or password is incorrect" even for unknown emails; argon2 always runs once | built | Prevents email probing by message or timing |
| Added endpoints the UI needs: `GET /api/me/consents`, `POST /api/me/accept-policies`, `GET /api/me/account-requests`; `MeOut.consent_required` | planned | Communication tab, Google consent screen and Privacy tab need them |
| Reset-link email: weak new password does not burn the token | built | User can retry |

## Mail (until module 10)

`identity/mail.py` is a seam. Tests collect messages in `mail.OUTBOX`; local development sends over SMTP to Mailpit (http://localhost:8025); staging and production only log a warning. Module 10 replaces `deliver()` with templated, queued SES delivery. Failures never fail the request.

## Environment notes

- Local servers from the earlier browser check may still be running (API :8000, web :5173). Stop them with `make services-down` plus killing the `uvicorn` and `vite` processes, or ignore them.
- Database port is **5433** (not 5432). Tests use database `one_academy_test` (created automatically) and Redis db 15.
- Open the web app at **http://localhost:5173**, not `127.0.0.1`.
- Dev DB is at migration `0001`; `make migrate` applies `0002`.

## Open items waiting on the founder

- **CLAUDE.md rules proposed, not yet approved:** (1) never read `docs/brd.txt` whole, search it first; (2) load the `/claude-api` skill only when writing code that calls the Claude API.
- **Telegram bot:** delete `@Oneacademy_foreman_bot` via @BotFather (`/deletebot`); its token appeared in chat.
- **Stale branches:** `module/00-foundation` and `module/01-frontend-shell` can be deleted.
- **Decisions pending** in [`decisions.md`](decisions.md): production database single-AZ vs Multi-AZ; GST/SAC treatment (CA).
- **Accounts for later modules:** Google OAuth client (module 02 live check), Mux (05), Razorpay test keys (07), AWS and Razorpay KYC (13).

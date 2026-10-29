# 02 · Identity and access

**Day:** 2
**Goal:** secure sign-up and login (email + Google), Redis-backed sessions with a concurrent-login limit, roles and permissions, CSRF, rate limiting, consents and an audit log. FastAPI includes none of these, and every later module depends on them.
**BRD:** FR-ROLE-01, FR-ROLE-02, FR-AUTH-01, -02, -05, -06, -07, -10, -11, -13; BR-05; SEC-02, -03, -10, -12; LEG-01

## Scope

| In | Deferred |
|---|---|
| Email + password with verification, Google login, password reset, sessions, logout everywhere, concurrent-session limit, RBAC with seeded roles, CSRF, rate limits, lockout, consents at signup, account settings, data export and deletion **requests**, audit log | Mobile OTP login (needs DLT registration), LinkedIn, 2FA (P2), SSO (P2), CAPTCHA (add Cloudflare Turnstile if abuse appears), custom-role editor UI (seed roles only) |

## Data model

| Table | Key columns | Notes |
|---|---|---|
| `users` | `id`, `email` (citext, unique), `email_verified_at`, `password_hash` (nullable for Google-only), `full_name`, `mobile` (nullable), `avatar_url`, `status` (`active` / `blocked` / `deleted`), `onboarded_at`, `last_login_at`, `failed_login_count`, `locked_until` | |
| `auth_identities` | `id`, `user_id`, `provider` (`google`), `provider_subject` (unique with provider), `email` | links Google accounts |
| `roles` | `id`, `code` (unique), `name`, `is_system` | |
| `permissions` | `id`, `code` (unique), `description` | |
| `role_permissions` | `role_id`, `permission_id` (composite PK) | |
| `user_roles` | `user_id`, `role_id` (composite PK) | a user can hold several roles |
| `password_reset_tokens` | `id`, `user_id`, `token_hash` (sha256), `expires_at`, `used_at` | single use, 1 hour |
| `consents` | `id`, `user_id`, `type` (`terms`, `privacy`, `academic_integrity`, `marketing`), `version`, `granted` (bool), `ip`, `user_agent`, `created_at` | append-only history (DPDP consent records) |
| `account_requests` | `id`, `user_id`, `type` (`data_export`, `deletion`), `status` (`open`, `done`, `rejected`), `handled_by`, `handled_at`, `notes` | handled manually by admin at MVP |
| `audit_logs` | `id`, `actor_user_id`, `action` (e.g. `user.role_granted`), `entity_type`, `entity_id`, `before` (jsonb), `after` (jsonb), `ip`, `created_at` | append-only; index on `(entity_type, entity_id)` and `created_at` |

**Redis keys**

| Key | Value | TTL |
|---|---|---|
| `sess:{session_id}` | hash: `user_id`, `created_at`, `last_seen_at`, `ip`, `user_agent` | 30 days sliding |
| `user_sess:{user_id}` | sorted set of session IDs scored by `created_at` | none |
| `rl:{bucket}:{key}:{window}` | counter | window length |

## Seeded roles and permissions

| Role | Permissions |
|---|---|
| `learner` | (none beyond being logged in) |
| `instructor` | `course.manage_own`, `session.manage_own` |
| `content_manager` | `course.manage`, `bundle.manage`, `session.manage`, `lead.view` |
| `support` | `user.view`, `order.view`, `enrolment.manage`, `lead.view` |
| `finance` | `order.view`, `order.manage`, `coupon.manage`, `report.view` |
| `super_admin` | all permissions, including `user.manage`, `role.manage`, `settings.manage`, `audit.view` |

Permission codes are defined once in `app/modules/identity/permissions.py` as constants. A seed command syncs them into the DB idempotently.

## API

| Method & path | Auth | Purpose |
|---|---|---|
| `POST /api/auth/signup` | public, rate-limited | `{email, password, full_name, accept_terms, accept_privacy, accept_integrity, marketing_opt_in}` |
| `POST /api/auth/verify-email` | public | `{token}` |
| `POST /api/auth/resend-verification` | public, rate-limited | `{email}`, always returns 200 |
| `POST /api/auth/login` | public, rate-limited | `{email, password}` → sets session + CSRF cookies |
| `GET /api/auth/google/login` | public | redirects to Google with `state`; `?next=` saved in session |
| `GET /api/auth/google/callback` | public | links or creates the user, sets the session, redirects to `next`, `/onboarding` or `/dashboard` |
| `POST /api/auth/logout` | user | deletes the current session |
| `POST /api/auth/logout-all` | user | deletes all of the user's sessions |
| `GET /api/auth/me` | optional | user, roles, permissions, `onboarded`; `null` if logged out |
| `POST /api/auth/forgot-password` | public, rate-limited | `{email}`, always returns 200 |
| `POST /api/auth/reset-password` | public | `{token, new_password}`; logs out all sessions |
| `GET /api/auth/csrf` | public | issues the `oa_csrf` cookie if missing |
| `PATCH /api/me` | user | name, avatar |
| `POST /api/me/change-password` | user | `{current_password, new_password}` |
| `POST /api/me/change-email` | user | sends a verification email to the new address; swaps on confirm |
| `GET /api/me/sessions` | user | list of active sessions (device, IP, last seen) |
| `DELETE /api/me/sessions/{id}` | user | end one session |
| `PUT /api/me/consents` | user | update marketing opt-in; writes a new consent row |
| `POST /api/me/account-requests` | user | `{type: data_export / deletion}` |

## Backend steps

1. **Password hashing** (`core/security.py`): an argon2-cffi `PasswordHasher` with defaults. Functions `hash_password` and `verify_password`, and `needs_rehash` checked on login. Minimum password length is 10; reject the 10k most common passwords from a bundled list.
2. **Signed tokens:** use itsdangerous `URLSafeTimedSerializer` with a separate salt per purpose (`email-verify` valid 24 h, `email-change` 24 h). Password reset uses a random 32-byte token whose sha256 is stored in `password_reset_tokens`.
3. **Session service** (`identity/sessions.py`):
   - `create_session(user, request)` writes `sess:{id}` and adds it to `user_sess:{user_id}`. If the user now has more than `MAX_CONCURRENT_SESSIONS` (default 2, configurable), remove the oldest (FR-AUTH-10, BR-05).
   - `load_session(session_id)` slides the TTL and updates `last_seen_at`, at most once per minute.
   - `destroy_session` and `destroy_all_sessions(user_id)`.
   - Cookie settings: `oa_session`, httpOnly, `Secure` outside local, SameSite=Lax, path `/`, max-age 30 days.
4. **Session middleware:** read the cookie, load the session, and attach `request.state.user_id`. Blocked or deleted users get their session destroyed.
5. **Dependencies** (`core/deps.py`):
   - `current_user_optional`, `current_user` (401 if missing), `verified_user` (403 `email_not_verified`)
   - `require_permission(*codes)`: loads the user's permissions (cached in Redis for 5 min under `perm:{user_id}`, cleared on role change) and returns 403 if any is missing.
6. **CSRF middleware:** on POST, PUT, PATCH and DELETE under `/api`, require the `X-CSRF-Token` header to equal the `oa_csrf` cookie. Exempt webhook paths (`/api/webhooks/*`). `oa_csrf` is a random value, not httpOnly, SameSite=Lax.
7. **Rate limiter** (`core/ratelimit.py`): a Redis fixed-window dependency `rate_limit(bucket, limit, window_s, key="ip" | "email")`. Apply it to:
   - login: 10 per 15 min per IP, 5 per 15 min per email
   - signup: 5 per hour per IP
   - forgot-password and resend-verification: 3 per hour per email
   On breach, return 429 `rate_limited` with a `Retry-After` header.
8. **Lockout:** after 10 consecutive failed logins, set `locked_until = now + 15 min`. Reset the count on success. Login errors always say "Email or password is incorrect" so attackers can't tell which emails exist.
9. **Signup flow:** validate input → require all three policy consents (FR-AUTH-06, ETH-02) → create the user with the `learner` role → write consent rows with the policy version → send the verification email (module 10) → create the session (an unverified user can browse but not buy; checkout requires `verified_user`).
10. **Google login:** register an Authlib Starlette OAuth client for Google with scopes `openid email profile`. On callback:
    - Match on `(google, sub)`. If none, match on a verified email and link it. If still none, create the user with `email_verified_at = now` and the `learner` role, and send them to a consent screen to accept policies before continuing.
    - Store the `next` path in a short-lived signed cookie, and only allow relative paths (prevents open redirects).
11. **Audit service:** `audit.record(db, actor, action, entity, before, after, request)`. Call it from every admin mutation (roles, enrolments, refunds, settings) (FR-ADM-29, SEC-12).
12. **Seed command:** `make seed` runs `python -m app.cli seed` to sync roles and permissions and create the first super admin from `SEED_ADMIN_EMAIL` with a one-time password printed once.

## Frontend steps

1. **`/signup`:** name, email, password with a strength hint, three required checkboxes linking to the policies, and an optional marketing checkbox. Also a "Continue with Google" button. On success, show "Check your email to verify your account."
2. **`/login`:** email and password, Google button, "Forgot password?" link. Respects `?next=`.
3. **`/verify-email?token=`:** calls the API and shows success or an expired-link message with a resend button.
4. **`/forgot-password`** and **`/reset-password?token=`.**
5. **Unverified banner** in `AppLayout`: "Verify your email to buy courses" with a resend button.
6. **`/account`** with tabs:
   - Profile: name, avatar upload (presigned S3 upload, module 05 helper)
   - Security: change password, active sessions list with "Log out" per session, and "Log out of all devices"
   - Communication: marketing opt-in switch
   - Privacy: "Download my data" and "Delete my account" request buttons with a confirmation step, plus the grievance officer contact
7. **Google consent screen** (`/onboarding/consent`) for new Google users.

## Tests

- Signup rejects missing consents, a weak password and a duplicate email (case-insensitive).
- Login fails with a wrong password, locks after 10 failures and unlocks after 15 minutes (freezegun).
- A third session evicts the oldest when the limit is 2.
- A POST without a CSRF header returns 403; webhook paths are exempt.
- `require_permission` allows super_admin, denies learner, and the cache clears on role change.
- Password reset token is single-use, expires after 1 hour and logs out all sessions.
- Google callback links an existing verified email and rejects external `next` URLs.
- Rate limiter returns 429 after the limit, with `Retry-After`.

## Done when
- [ ] A user can sign up, verify, log in, reset their password and log out everywhere on staging
- [ ] Google login works with the staging redirect URI
- [ ] Opening a third browser logs out the oldest session
- [ ] Admin endpoints return 403 for learners
- [ ] Consent rows and audit rows are written as expected

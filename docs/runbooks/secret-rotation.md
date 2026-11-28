# Runbook: rotate a secret

**Use when:** a secret may have leaked (pasted in chat, committed, a laptop lost), a person with access leaves, or on the yearly rotation.
**Related:** [`deploy.md`](deploy.md) (the list of production settings).

## General steps

1. Create the new value at the provider (or generate one: `openssl rand -base64 48`).
2. Vercel, Settings, Environment Variables: edit the value for **Production** (and Preview if it has its own), mark it sensitive.
3. Redeploy production (Deployments, the current one, Redeploy) so the new value is used.
4. Check the feature that uses it (table below).
5. Revoke the old value at the provider.
6. Update `.env.local` on machines that need it. Never commit a secret; `.env*` is git-ignored except `.env.example`.

## Per secret

| Secret | Effect of changing it | Check after |
|---|---|---|
| `SESSION_SECRET` | not read by the code today (sessions are random tokens stored hashed in the database); reserved for future signing | none |
| `CRON_SECRET` | the scheduler must send the new value: run `npm run db:schedule -- --apply` with the new value in `.env.local` | `npm run db:schedule -- --status` shows replies 200 |
| Database password (Supabase) | Supabase, Database settings, reset password; update `DATABASE_URL` in Vercel and `DB_PASSWORD` locally | `/api/health` |
| `RAZORPAY_KEY_SECRET` | Razorpay, API keys, regenerate; update Vercel | a test payment (test mode) or Admin, Orders, Reconcile now on a pending order |
| `RAZORPAY_WEBHOOK_SECRET` | Razorpay, Webhooks, edit the secret; update Vercel at the same time (events in between fail and are retried by Razorpay) | Razorpay shows deliveries answered 200 |
| `MUX_TOKEN_ID` / `MUX_TOKEN_SECRET` | Mux, Access tokens, create a new one (Mux Video and System, read and write), revoke the old | upload a short video in the studio |
| `MUX_SIGNING_KEY_ID` / `MUX_SIGNING_KEY_PRIVATE` | Mux, Signing keys, create a new one; old playback tokens stop working when the old key is deleted | play a lesson video |
| `MUX_WEBHOOK_SECRET` | Mux, Webhooks | a video upload turns "ready" without pressing "check status" |
| `EMAIL_API_KEY` (Resend) | Resend, API Keys, create a new key with "Sending access" for shodhcoach.com; update Vercel; delete the old one | Admin, Settings, templates: send a test email |
| `GOOGLE_CLIENT_SECRET` | Google Cloud, Credentials, the OAuth client, add a secret, then delete the old | Continue with Google |

## Pending

- The first Mux token was pasted in chat on 28 Nov 2026 and must be replaced (see `docs/progress.md`, open items).
- The Resend API key was pasted in chat on 28 Nov 2026: replace it once email works (it is sending-only, which limits the damage).

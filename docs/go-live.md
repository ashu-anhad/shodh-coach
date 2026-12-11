# Go-live checklist

B7's "done when": this list is signed off. Each line has an owner. **Code** lines are done in the repository; **Founder** lines need accounts, decisions or people outside the code. Tick a line only when it has been checked on production (or staging, where stated).

Last updated: 28 Nov 2026 (B7a).

## 1. Blockers: the site cannot launch without these

| # | Item | Owner | Status |
|---|---|---|---|
| 1.1 | **Live email provider** (D4): **Resend**, built (`src/server/providers/resend.ts`). `EMAIL_PROVIDER=resend` and `EMAIL_API_KEY` (sending-only key) are set in Vercel Production and `.env.local`. Without them production refuses to send instead of pretending. | Code | done 28 Nov (waits on 1.2 to deliver) |
| 1.2 | **Verify shodhcoach.com in Resend** (done 28 Nov: DKIM, `send` and `rsend` CNAMEs and DMARC added at Hostinger; the test send succeeded; the receiving MX was left out on purpose): Resend, Domains, Add domain `shodhcoach.com` (region closest to India), then add the records it shows (DKIM `resend._domainkey` TXT, SPF `send` MX and TXT) at **Hostinger** (the domain's DNS host), plus DMARC `_dmarc` TXT `v=DMARC1; p=none; rua=mailto:dmarc@shodhcoach.com`. Press Verify. Still to do: send a test to Gmail and Outlook and check it is not spam. | Founder | mostly done |
| 1.3 | ~~**Mobile OTP login** sends no SMS in production (mock).~~ Decided 12 Dec: OTP login removed from the code; sign-in is email and password, or Google (2.2). | Founder (decision) | open |
| 1.4 | **Production settings in Vercel**: `NEXT_PUBLIC_MODE=api`, `APP_URL`, `DATABASE_URL` (Singapore transaction pooler), `CRON_SECRET`, `SESSION_SECRET` (see `runbooks/deploy.md`). | Code | done 28 Nov: production in API mode, functions in `sin1` |
| 1.5 | **Scheduler**: `npm run db:schedule -- --apply` (pg_cron calls `/api/jobs/run` every minute), then `--status` shows replies 200. Without it: no reminders, no doubt escalation, unpaid orders never expire, renewals never run. | Code | done 28 Nov: runs every minute, replies 200 |
| 1.6 | **First super admin**: sign up on the live site, verify the email, then `npm run db:admin -- you@shodhcoach.com`. `npm run db:verify` fails until this exists. | Founder | done 28 Nov: ashuanhad@gmail.com |
| 1.7 | **Seller tax details** (Admin, Settings, Tax): legal name, GSTIN, address, state code, SAC. They are placeholders (`27AAAAA0000A1Z5`). Every invoice keeps the details it was issued with, so set them before the first sale. | Founder with the CA | open |
| 1.8 | **CA sign-off** (D8): invoice and credit note numbering (continuous or restart each April), invoice layout, SAC 999293 at 18%, GST split rules. Send a sample invoice and credit note PDF from staging. | Founder, CA | open |
| 1.9a | **GST (12 Dec)**: not registered, so after the merge: Admin → Settings → Tax and refunds: **clear the GSTIN**, put the real legal name (your name as an individual) and address, save. Check one checkout shows "GST: Not charged" and the receipt is a "Bill of supply". CA to confirm. | Founder | open |
| 1.9 | **Razorpay live** (D7). 12 Dec: live keys checked (read-only call answered 200) and `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` added to Vercel Production (sensitive); `PAYMENT_PROVIDER=razorpay` **set 12 Dec 02:35 IST, live payments on**; live webhook created by the founder. First real purchase (₹1,500 UPI) and refund done 12 Dec; confirm the refund shows as processed. Earlier: account registered as Individual (no business documents); **test keys work locally** (`.env.development.local`: real test orders, checkout opens with UPI, QR, cards, netbanking). Still to do: KYC done, live keys in Vercel (`PAYMENT_PROVIDER=razorpay` and three keys), webhook `https://www.shodhcoach.com/api/webhooks/razorpay` with the events in `qa/payment-matrix.md`, auto-capture on. First run the manual payment matrix in test mode on staging; then one real low-value purchase and refund in live mode. | Founder | open |
| 1.10 | **Backups** meet NFR-07/08: Supabase paid plan, point-in-time recovery add-on, our own daily dump to a separate location kept 30 days. Then the **restore drill** in `runbooks/restore.md`, recorded there. | Founder (plan and add-on), then drill | open |
| 1.12 | **YouTube switch deploy** (decision 12 Dec 2026): when `feature/course-flow-redesign` is merged into `develop`, apply migrations `0006_youtube_video` and `0007_remove_mux` to production (`npm run db:migrate`). 0007 drops the Mux table and columns. | Code | open |
| 1.13 | **YouTube channel**: in YouTube Studio verify the channel by phone and turn on live streaming (the first activation can take up to 24 hours). Upload course videos as **Unlisted** with "Allow embedding" on; paste each link in the studio. Re-paste the SPSS lesson "Interface, variables and data entry" (its Mux video is dropped). Keep your own copy of every video. | Founder | open |
| 1.15 | **Privacy policy: add the "Videos" paragraph.** Production keeps its own copy of the legal pages (saved from Admin), so the new default text does not appear by itself. In Admin → Site content → Pages → Privacy policy, add a section "Videos": "Course videos and live sessions play in YouTube's player in privacy-enhanced mode. When you press Play, YouTube (Google) receives the information its player needs, such as your IP address and device details, under Google's privacy policy. We do not share your name or email with YouTube." Then the lawyer review (2.6). | Founder | open |
| 1.14 | **Close Mux** after 1.12: delete the videos, the webhook and the tokens in Mux, close the account; remove `VIDEO_PROVIDER` and `MUX_*` from Vercel and `.env.local`. | Founder | open |
| 1.11 | **Domain**: `shodhcoach.com` and `www` on Vercel (one redirects to the other), HTTPS certificate issued. `APP_URL` matches. | Founder | open |

## 2. Before launch day

| # | Item | Owner | Status |
|---|---|---|---|
| 2.1 | ~~Replace the Mux token that was pasted in chat.~~ Mux is removed (12 Dec): close the account instead (1.14). | Founder | superseded |
| 2.2 | **Google sign-in** (the only quick login since OTP was removed): in Google Cloud Console, (1) OAuth consent screen: External, app name ShodhCoach, support email, logo optional, authorised domain `shodhcoach.com`, privacy and terms links, scopes `openid`, `email`, `profile` only (no verification review needed for these), then **Publish app** (in "Testing" only listed test users can sign in); (2) Credentials → Create OAuth client ID → Web application, authorised JavaScript origin `https://www.shodhcoach.com`, authorised redirect URI `https://www.shodhcoach.com/api/auth/google/callback` (add `http://localhost:3000/api/auth/google/callback` on a second client for local work); (3) Vercel → Settings → Environment Variables → Production: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (never paste the secret in chat), then redeploy. Check: Admin → Settings → Integrations shows **On**; `/api/auth/google/start` redirects to accounts.google.com; sign in with a new account (goes to the consent screen) and with an existing one (links by email). | Founder | **done 12 Dec**: OAuth client created; `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (sensitive) set in Vercel Production; production redeployed (same `develop` code); `/api/auth/google/start` goes to Google's sign-in page with the shodhcoach.com callback. Left: try a new and an existing account on the live site; make sure the consent screen is published (not "Testing") |
| 2.3 | **Uptime monitor with alerts** (NFR-18) on `https://www.shodhcoach.com/api/health` every 1 to 5 minutes, alert by email or SMS (UptimeRobot, Better Stack or similar). Error alerts: none yet (the founder chose Vercel logs only); check Vercel Logs for `level:error` daily in the first weeks. | Founder | open |
| 2.4 | **Vercel Web Analytics** switched on in the Vercel project (Analytics tab). Code is in place and only loads on Vercel. | Founder | open |
| 2.5 | **Staging**: a separate Supabase project and Vercel preview settings (test Razorpay keys). Load the sample data there only. Run `npm run load-test` at 500 users against it (`runbooks/load-test.md`). | Founder (projects), then code | open |
| 2.6 | Real content: courses, mentors, prices, plans, help articles, legal pages reviewed by a lawyer (privacy policy names the processors: Supabase, Vercel, Razorpay, YouTube (Google) for video, the email provider, Google sign-in). | Founder | open |
| 2.7 | The cookie banner asks for analytics consent, but Vercel Web Analytics sets no cookies and no other trackers exist. Keep it (for future GA or pixels) or remove it; adjust the cookie policy text either way. | Founder (decision) | open |
| 2.8 | Two-factor sign-in on the Vercel, Supabase, Razorpay, Google (YouTube channel and Cloud) and GitHub accounts. | Founder | open |
| 2.9 | Mentors add their meeting link; hosts paste the YouTube Live link on each live session before it starts (it cannot be added once the session has ended). | Founder, mentors | open |
| 2.10 | Support inbox `support@shodhcoach.com` and `grievance@shodhcoach.com` exist and are read (they appear on the site and in emails). | Founder | open |

## 3. Built and checked in B7a (code)

| # | Item | Evidence |
|---|---|---|
| 3.1 | Security review (OWASP top 10) of the server; 4 findings fixed with regression tests (checkout seating for course-only sessions, quiz and assignment ids from other courses, open redirect in `next`, OTP account enumeration). | `src/server/commerce/commerce.test.ts`, `src/server/studio/studio.test.ts`, `src/config/navigation.test.ts`, `src/server/auth/auth.test.ts` |
| 3.2 | Dependency audit: `npm audit --omit=dev` finds 0 vulnerabilities; 4 moderate ones are in development tools only (drizzle-kit's esbuild). | `npm audit` |
| 3.3 | Security headers on every response: content security policy (no eval, no framing, scripts only from the site, Razorpay and Vercel), HSTS, nosniff, referrer and permissions policies. Checked in a browser on 29 pages: no violations. | `src/config/securityHeaders.ts`, `npm run e2e:audit` |
| 3.4 | Abuse and rate limits: public forms, certificate checks, search, sign-up, OTP, tickets, doubts, replies, uploads, bookings. | `src/server/abuse.test.ts` |
| 3.5 | Accessibility regression (WCAG 2.1 A and AA with axe-core) on 29 pages for visitors, learners and admins: no problems. | `npm run e2e:audit` |
| 3.6 | Load test at 500 concurrent users: p95 4 ms locally, no errors. | `runbooks/load-test.md` |
| 3.7 | Data checks (money, numbering, seats, coupons, double bookings, jobs, scheduler). | `npm run db:verify` |
| 3.8 | Structured logs for Vercel (errors with request id, slow requests, job failures). | `src/server/log.ts` |
| 3.9 | Runbooks rewritten: deploy, rollback, restore (with drill), payment reconciliation, secret rotation, load test. | `docs/runbooks/` |
| 3.10 | Full browser suites (demo and API mode) pass. | `npm run e2e`, `npm run e2e:api` |

## Sign-off

| Role | Name | Date | Signature |
|---|---|---|---|
| Founder | | | |
| CA (invoices, section 1.8) | | | |

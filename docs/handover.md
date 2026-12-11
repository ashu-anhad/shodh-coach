# Handover: where the work stands (12 Dec 2026)

This file is for whoever continues the work: the founder, GitHub Copilot or another AI assistant. Read it first, then `CLAUDE.md` (project rules) and `docs/progress.md` (full history). If this file and the code disagree, trust the code and fix this file.

## 1. In one paragraph

ShodhCoach is a Next.js 16 + PostgreSQL learning platform for PhD scholars (India). Production runs at https://www.shodhcoach.com in API mode on Vercel + Supabase (Singapore). Two pieces of work are in progress on the branch **`feature/course-flow-redesign`**, which is **not merged and not deployed**:

1. **Course flow redesign** (Admin and Studio): **finished and committed** (`b012a8d`), plus one small uncommitted fix ("Preview as learner").
2. **YouTube instead of Mux** for lesson videos, YouTube Live for live sessions, and Mux removed: **steps 1 to 7 done and checked, not committed** (waiting for the founder's "commit"). Step 8 (our own live chat) remains.

## 2. Rules that matter (from CLAUDE.md and the founder)

- **Commit or push only when the founder asks.** Work on feature branches. `develop` is production: every push to `develop` deploys shodhcoach.com.
- Change data only through `src/lib/services/` (browser) and `src/server/` (API). Money is integer paise; dates are UTC ISO strings shown in IST.
- Accessibility is required: labels on every field, 44 px tap targets, keyboard use, works at 360 px wide.
- Record decisions in `docs/decisions.md`. Update `docs/progress.md` when work stops.
- Next.js 16 has breaking changes: check `node_modules/next/dist/docs/` when an API behaves unexpectedly.

## 3. Local setup (how to run it)

- `npm run dev` → http://localhost:3000. It uses a **local copy of the production database**: database `shodhcoach` in the PostgreSQL 18 installed on the Mac (`/Library/PostgreSQL/18`, port 5432, user `postgres`), set in `.env.development.local` (git-ignored; also forces mock email and payments). Delete that file to point dev at production again.
- The founder's account on the local copy is a super admin with a local-only password (the founder knows it; production's password is unchanged). Set a new one with a small script using `hash` from `@node-rs/argon2` on `users.password_hash`, only against the local copy. In pgAdmin the database is under **PostgreSQL 18 → Databases → shodhcoach**.
- **Danger:** every `npm run db:*` script reads `.env.local` = **production**. To migrate the local copy instead:
  `env -u DB_HOST -u DB_PASSWORD -u DATABASE_DIRECT_URL DATABASE_URL="postgresql://postgres:<local pw>@127.0.0.1:5432/shodhcoach" npx drizzle-kit migrate`
- Throwaway test server with sample data (accounts use password `Demo@12345`, e.g. `ananya@`, `vikram@`, `priya@`, `rajesh@`, `content@demo.shodhcoach.in`):
  `NEXT_PUBLIC_MODE=api DATABASE_URL=pglite://memory PGLITE_SEED=sample EMAIL_PROVIDER=mock PAYMENT_PROVIDER=mock npm run dev`
- **Reload loop gotcha:** after switching `NEXT_PUBLIC_MODE` (demo ↔ api) between dev-server runs, the page can reload forever. Fix: stop the server, `rm -rf .next`, start again.
- Refreshing the local copy from production: steps in `docs/running-locally.md` ("Local copy of production"). The `pg_dump` in this PostgreSQL 18 install writes `SET (pg_attver…)` lines that must be stripped.
- Checks: `npm run check` (lint, typecheck, unit tests, production build), `npm run e2e` (browser smoke test, demo mode, needs Chrome and a running dev server).

## 4. Course flow redesign: DONE (committed `b012a8d`)

- One Courses screen for Admin (`/admin/courses`) and Studio (`/studio/courses`): status filters with counts (`?status=`), search, "waiting for your review" banner, next step per course. Editor at `…/courses/[id]` in both areas (Admin pages re-export the Studio pages).
- Editor on one page with four steps (`?step=basics|curriculum|pricing|page`), always-visible publishing checklist, unsaved-change tracking, status-aware main button and a "More" menu.
- Lifecycle rules in **`src/lib/courseLifecycle.ts`** (shared by browser, server and screens): managers publish directly; instructors submit or take back; unlist and publish again; archive and restore; delete unused drafts (managers also archived ones); duplicate.
- Key files: `src/components/studio/{CoursesScreen,CourseEditor,CourseActions,CourseForms,CurriculumEditor,EditorParts,NewCourseDialog,courseBase}.tsx`, `src/components/ui/{ActionMenu,ConfirmDialog}.tsx`, `src/server/studio/courses.ts`.
- **Uncommitted follow-up** (4 files): "Preview as learner" is a visible button in the editor header and in each list row's More menu; the public course page loads the studio data so staff can preview drafts in API mode (`src/app/(public)/(site)/courses/[slug]/page.tsx`).

## 5. YouTube instead of Mux: steps

Founder's decisions (12 Dec): all videos on YouTube (Unlisted videos on the founder's channel); live sessions on YouTube Live only for now (Zoom/Meet later; the existing meeting-link field was left as it was); the stream itself becomes the recording; Mux removed from the code completely; our own live chat later (step 8). The founder accepted that an Unlisted link can be shared by an enrolled learner; mitigations: the id is sent only after the access check and only when Play is pressed, scrambled; a leaked video is replaced by pasting a new link. Never cover or modify YouTube's player (YouTube's developer policies).

| Step | What | State |
|---|---|---|
| 1 | `src/lib/youtube.ts`: parse any YouTube link to the 11-character id; scramble/unscramble. Tests `src/lib/youtube.test.ts` | done, tested |
| 2 | Migration `drizzle/0006_youtube_video.sql`: `lessons.youtube_id`, `live_sessions.youtube_id`, format CHECK constraints | done; applied to the **local copy only** |
| 3 | Server, lessons: curriculum save stores the id; only the studio gets it (`assembleCourses(..., { withVideo: true })`); `/api/learn/lessons/[id]/playback` returns `{ v: scrambled }` after the access check; checklist "Add a YouTube link to every video lesson"; duplicate copies links | done, tested |
| 4 | Server, live: session form takes `youtubeId`; `hasStream` is public, the id only for hosts/managers; `/api/live/[id]/stream` (seat holders from 30 min before the start, hosts any time); `/api/live/[id]/recording` (after the end, existing recording rules); ending a streamed session makes the recording available | done, tested |
| 5 | Mux removed: provider, routes (`/api/studio/videos`, `/api/webhooks/mux`, `/api/dev/video-upload`), upload component, `@mux/mux-player-react`, env vars, job `video.delete`; Admin → Settings → Integrations has a "YouTube (video)" channel-link box; CSP allows YouTube only. Migration `drizzle/0007_remove_mux.sql` drops the `videos` table and `lessons.video_name`/`mux_asset_id` | done; build passes; migration applied to the **local copy only** |
| 6 | Screens: `src/components/learning/YouTubePlayer.tsx` (YouTube's IFrame API, privacy-enhanced host, progress every second, end, length); `VideoPlayer.tsx` (cover + Play, fetches the id on Play, `demoId` in demo mode, `autoLoad` for previews); lesson editor YouTube field with preview and automatic length/title (`CurriculumEditor.tsx`); session form "YouTube Live link" (`SessionForm.tsx`); live page stream + recording (`src/app/(public)/(site)/live/[slug]/page.tsx`); "Watch live" on My sessions; lesson completes when the video ends | **done, tested**: browser walk-through **22/22 passed** in API mode (editor preview + length, Play-on-demand, progress saved, refusals, live stream, recording, 360 px, no CSP blocks); studio section of `e2e/smoke.mjs` **15/15 passed** in demo mode; typecheck and lint clean |
| 7 | Docs: `docs/decisions.md` (4 entries, 12 Dec), `docs/go-live.md` (1.12 to 1.15: migrations, YouTube channel, close Mux, privacy text), runbooks and `docs/running-locally.md` without Mux, privacy notice "Videos" section in `src/data/legal.ts`, `SEED_VERSION` b8-1. Checks: lint, typecheck and production build pass; 432 of 437 tests pass (the 5 known failures) | **done; not committed** |
| 8 | Our own live chat beside the stream | **to do** (plan below) |

## 6. Remaining work, in order

1. **Commit** steps 1 to 7 and the "Preview as learner" fix on `feature/course-flow-redesign`, when the founder says so (about 70 files).
2. **The founder reviews** the YouTube flow on the local copy: paste a YouTube link into a video lesson (Studio → course → Curriculum → lesson), play it as a learner, set a YouTube Live link on a session.
3. **Step 8: our own live chat** (founder asked for it; build after step 7 is approved). Plan agreed so far: chat beside the YouTube Live player on the session page; only seat holders, hosts and staff, during the session window; host can delete a message, mute a person for the session, pin a message; rate limit per person; plain text; messages stored so the host can read or export them afterwards; on phones below the video. The stack is Next.js + PostgreSQL only (no websockets, Redis or queues, by decision), so the browser polls every 2–3 s (`GET /api/live/[id]/chat?after=<id>`). Needs: a migration (`live_chat_messages`, `live_chat_mutes`, row-level security on like every table), server functions with tests, demo-mode service, UI, decisions entry.
4. **Going live** (only when the founder says so):
   - Merge `feature/course-flow-redesign` into `develop` (this deploys).
   - **Apply migrations 0006 and 0007 to production** (`npm run db:migrate` reads `.env.local` = production). Do it right before or with the deploy: 0007 drops the Mux table and columns.
   - Founder: re-upload the SPSS lesson "Interface, variables and data entry" to YouTube as Unlisted and paste its link (its Mux video is dropped by 0007; three other Mux videos were in the archived "PLSM Overview" course).
   - Founder: turn on live streaming in YouTube Studio (phone verification; the first activation can take up to 24 hours).
   - Founder: in Mux, delete the videos, the webhook and the tokens, close the account; in Vercel, remove `VIDEO_PROVIDER` and `MUX_*`; the same lines in `.env.local` can go (the app ignores them now).

## 7. Things the founder still owes (from before)

From `docs/progress.md`: reset the Supabase database password, the Resend API key and the Mux token (all were pasted in chat); delete the old Tokyo Supabase project; the rest of `docs/go-live.md` (Razorpay live, CA sign-off on invoices, Google OAuth client, backups and restore drill, uptime monitor, OTP decision). Also: pick the next admin area to redesign (users, orders or site content).

## 8. Known issues

- **5 unit tests fail before and after this work** (sample data dates have passed): `src/lib/services/support.test.ts` (plan tier; mentoring refund; reschedule), `src/server/catalogue/search-resources.test.ts` (member resources), `src/server/live/live.test.ts` (over HTTP registration). Not fixed yet.
- Once a session has ended it cannot be edited, so the YouTube Live link must be set before or during the session.
- The lesson editor's preview needs internet access to YouTube; headless browsers show it black but it still reports the length.

## 9. Where to look

| Topic | Files |
|---|---|
| YouTube links and scrambling | `src/lib/youtube.ts` |
| Who may watch (lessons, streams, recordings) | `src/server/video.ts`, routes under `src/app/api/learn/lessons/[id]/playback`, `src/app/api/live/[id]/{stream,recording}` |
| Players | `src/components/learning/YouTubePlayer.tsx`, `VideoPlayer.tsx`, `MockVideo.tsx` (demo) |
| Course lifecycle | `src/lib/courseLifecycle.ts`, `src/server/studio/courses.ts`, `src/components/studio/CourseActions.tsx` |
| Live sessions | `src/server/live/sessions.ts`, `src/components/studio/SessionForm.tsx`, `src/app/(public)/(site)/live/[slug]/page.tsx` |
| Database schema and migrations | `src/server/db/schema.ts`, `drizzle/` (0006, 0007 new) |
| Security headers | `src/config/securityHeaders.ts` |
| Tests | `src/server/video.test.ts`, `src/server/studio/studio.test.ts`, `src/lib/courseLifecycle.test.ts`, `src/lib/youtube.test.ts`, `e2e/smoke.mjs` |

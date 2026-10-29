# 06 · Learning and progress

**Days:** 4–5
**Goal:** a single source of truth for who can access what (enrolments), a learner dashboard, and a course player that resumes where the learner left off and tracks progress.
**BRD:** BR-01, BR-02, FR-BUN-07, FR-PROF-06, FR-CRS-05 to -09, -14 (simple drip), -15 (stretch), -17, -21; FR-CAT-06 (free previews); UJ-03; NFR-03

## Scope

| In | Deferred |
|---|---|
| Enrolments from any source, access checks, "My Learning" dashboard, player page with sidebar, Mux player with signed tokens, resume position, auto-complete at 90%, manual complete, prev/next, downloadable resources via signed URLs, free preview lessons, access expiry, drip by days since enrolment | Lesson Q&A (doubts are manual via WhatsApp at launch), notes and bookmarks (P2), transcripts (P2), prerequisite locks (stretch), offline downloads (P3), gamification (P2), course announcements (post-launch) |

## Data model

| Table | Key columns | Notes |
|---|---|---|
| `enrolments` | `id`, `user_id`, `course_id`, `source` (`purchase` / `bundle` / `admin` / `free` / `institution` / `membership`), `source_ref_id` (order item or admin action), `status` (`active` / `revoked` / `expired`), `starts_at`, `expires_at` (null = lifetime), `progress_pct` (cached), `last_lesson_id`, `last_activity_at`, `completed_at` | **unique (`user_id`, `course_id`)** keeps one row per course even if bought twice or via a bundle (FR-BUN-07) |
| `enrolment_grants` | `id`, `enrolment_id`, `source`, `source_ref_id`, `expires_at`, `revoked_at` | history of every grant; the enrolment's `expires_at` is the max of active grants |
| `bundle_enrolments` | `id`, `user_id`, `bundle_id`, `order_item_id`, `created_at` | lets learning paths show path progress |
| `lesson_progress` | `user_id`, `lesson_id` (composite PK), `course_id`, `status` (`in_progress` / `completed`), `position_s`, `watched_s`, `completed_at`, `updated_at` | |

Lessons may carry `drip_days` (int, nullable): unlocked `drip_days` after `enrolments.starts_at`.

## Access rules (BR-01, BR-02)

One function, `access.can_view_lesson(user, lesson) → (allowed, reason)`:
1. If `lesson.is_preview` and the course is published or unlisted: allowed for anyone, including logged-out visitors when `PREVIEW_REQUIRES_LOGIN=false` (FR-CAT-06).
2. Staff with `course.manage`, or the course's instructors: allowed.
3. An enrolment exists with `status = active` and (`expires_at` is null or in the future): allowed, unless drip-locked (reason `drip_locked`, with `unlocks_at`).
4. Otherwise: denied (reason `not_enrolled` or `expired`).

Every player and resource endpoint calls this. Nothing else decides access.

## Fulfilment service

`enrolment.grant(user, course, source, source_ref_id, access_days)`, called by commerce (module 07), admin (module 11) and free enrolment:
- Upsert the enrolment. If it already exists, extend `expires_at` to the later of the two (lifetime wins), and reactivate it if expired or revoked.
- Add an `enrolment_grants` row.
- Increment `courses.enrolment_count` when the enrolment is new.
- Must be idempotent per (`source`, `source_ref_id`): calling it twice for the same order item changes nothing.

`enrolment.revoke(source, source_ref_id)` revokes that grant (used by refunds and admin), then recomputes the enrolment. It stays active if other grants remain.

A beat task `expire_enrolments` runs hourly and sets `status = expired` where `expires_at < now`.

## API (learner)

| Method & path | Purpose |
|---|---|
| `GET /api/me/learning` | dashboard: enrolled courses with progress, last lesson, expiry; learning paths with path progress; upcoming sessions (module 09); next step (module 03) |
| `POST /api/learn/courses/{slug}/enrol-free` | for ₹0 courses, `verified_user` |
| `GET /api/learn/courses/{slug}` | player shell: curriculum with lock state per lesson, per-lesson progress, course progress, resume lesson ID |
| `GET /api/learn/lessons/{id}` | lesson content per type. Video: `playback_id`, `playback_token`, `thumbnail_token`, `storyboard_token`, `resume_position_s`. Text: markdown. Resources: list. Quiz: summary (module 08) |
| `POST /api/learn/lessons/{id}/progress` | `{position_s, watched_delta_s}`, sent every 15 s while playing and on pause or unload |
| `POST /api/learn/lessons/{id}/complete` | manual complete (text and file lessons, or a video at the learner's choice) |
| `GET /api/learn/resources/{file_id}/download` | access check → 302 to a presigned S3 GET URL valid 5 min, with `Content-Disposition: attachment` |

## Backend steps

1. Create the models and migration, including the unique constraint on (`user_id`, `course_id`).
2. Implement the `access` module and the fulfilment service exactly as above, with thorough unit tests. Payments depend on them.
3. **Progress update:**
   - Clamp `position_s` to `[0, duration_s]`. Cap `watched_delta_s` at 30 per call so skipping ahead can't fake watch time.
   - Upsert `lesson_progress`. If `watched_s / duration_s >= COMPLETE_THRESHOLD` (default 0.9, FR-CRS-07), mark it completed.
   - On completion, recompute the enrolment's `progress_pct` as completed lessons divided by total non-archived lessons, and set `last_lesson_id` and `last_activity_at`.
   - If `progress_pct == 100`, set `completed_at` and enqueue `certificates.check_and_issue(user, course)` (module 08).
   - Throttle writes: at most one DB write per lesson per 10 s per user (a Redis key guards this).
4. **Resume:** `resume_lesson_id` is `last_lesson_id`, or the first incomplete unlocked lesson.
5. **Playback tokens:** issued with a 6-hour TTL. The player asks for a fresh lesson payload if a token expires mid-session.
6. **Resource downloads:** only `scan_status = clean`. Log downloads (`download_logs`: user, file, time) to spot abuse.

## Frontend steps

1. **Dashboard (`/dashboard`):**
   - Next step card (module 03)
   - "Continue learning" carousel: course thumbnail, progress bar, last lesson title, Resume button
   - My courses grid with progress, plus a "Completed" filter
   - Learning paths with step progress (course 2 of 4)
   - Upcoming live sessions (module 09)
   - Empty state for new users: recommended starter courses for their stage
2. **Player (`/learn/:courseSlug/:lessonId?`):**
   - Layout: content area plus a curriculum sidebar on desktop (collapsible). On mobile, the sidebar becomes a bottom sheet opened from a "Contents" button.
   - Sidebar: sections, lessons with type icon, duration, a tick when complete, a lock with "Unlocks on <date>" for drip, and a course progress percentage at the top (FR-CRS-06).
   - **Video:** `@mux/mux-player-react` with `playbackId`, `tokens={{playback, thumbnail, storyboard}}`, `startTime=resume_position_s`, playback rates 0.5–2, captions when present, and keyboard shortcuts (built in). Listen to `timeupdate` (throttled to 15 s), `pause` and `ended` to post progress. Use `navigator.sendBeacon` on page hide.
   - **Text:** rendered markdown (sanitised) with a "Mark complete" button.
   - **File:** description plus a download button.
   - Under the content: resources list, then Previous / Next buttons. "Next" auto-advances after a video ends, with a 5-second countdown the learner can cancel.
   - Expired access: a full-panel message with an "Extend access" CTA linking to the course page.
3. **Course page integration** (module 04): if the user is enrolled, the price box becomes "Go to course" and links to the resume lesson.
4. **Preview modal** on the course page uses the same lesson endpoint for preview lessons.

## Tests (integration, because access control is critical)

- Grant from purchase, then the same course from a bundle: one enrolment, two grants, and the expiry is the later one.
- Revoke one grant with another active: still active. Revoke the last: revoked.
- `grant` called twice with the same `source_ref_id` makes no change.
- Access is denied after expiry; drip-locked lessons report `unlocks_at`.
- A preview lesson is viewable logged out; a non-preview lesson isn't.
- Progress: deltas over 30 s are capped; 90% watched marks complete; 100% course enqueues a certificate check.
- The resource download returns 403 for non-enrolled users and for unscanned files.
- The lesson payload never includes a playback token when access is denied.

## Done when
- [ ] A learner enrolled by admin sees the course on the dashboard, plays the video, leaves, and resumes at the same second on another device
- [ ] Watching 90% ticks the lesson; progress shows on the dashboard and roadmap
- [ ] A non-enrolled user can open preview lessons but gets "not enrolled" for others
- [ ] Copying a playback URL into another browser fails after the token expires

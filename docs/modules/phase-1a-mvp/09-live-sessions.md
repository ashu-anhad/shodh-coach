# 09 · Live sessions

**Day:** 9
**Goal:** list webinars, workshops and live classes; let eligible learners register; reveal the join link shortly before start; send reminders; attach recordings afterwards.
**BRD:** FR-LIVE-01 (types a–d, g), -02, -04, -05 (capacity; waitlist is a stretch), -06 (list view), -07, -08 (email), -09, -10 (manual link at MVP), -13, -16, -17 (stretch), -18; FR-WEB-07; UJ-04; BR-09

## Scope

| In | Deferred |
|---|---|
| Session CRUD, types, access rules (free / registered users / enrolled in a course or bundle), capacity, registration, join link revealed 15 min before, add-to-calendar (.ics + Google link), email reminders (on registration, 24 h, 1 h), recording attached after, session materials, cancel/reschedule with email, webinar lead capture | Paid standalone sessions (sell as a ₹ course of type `workshop` instead), Zoom API automation (stretch: paste links manually at MVP), automatic attendance, waitlist auto-promotion (stretch), recurring series (create individually), WhatsApp reminders, polls, in-platform embedding (P2) |

## Data model

| Table | Key columns | Notes |
|---|---|---|
| `live_sessions` | `id`, `slug`, `title`, `description`, `type` (`live_class` / `workshop` / `webinar` / `office_hours` / `guest_talk`), `starts_at`, `duration_min`, `timezone` (display, default Asia/Kolkata), `host_user_ids` (uuid[]), `capacity` (nullable = unlimited), `access` (`public` / `registered` / `course` / `bundle`), `course_id` / `bundle_id` (when access requires one), `join_url` (secret), `join_reveal_min` (default 15), `recording_video_asset_id` / `recording_url`, `status` (`scheduled` / `live` / `ended` / `cancelled`), `reminder_24h_sent_at`, `reminder_1h_sent_at`, `is_featured` | `join_url` is never in public responses |
| `session_materials` | `session_id`, `file_id`, `label`, `available` (`before` / `after`) | FR-LIVE-16 |
| `session_registrations` | `id`, `session_id`, `user_id` (nullable for webinar guests), `email`, `name`, `status` (`registered` / `cancelled` / `attended` / `no_show`), `registered_at`, `source_lead_id` | unique (`session_id`, `email`) |
| `session_feedback` (stretch) | `session_id`, `user_id`, `rating` 1–5, `comment` | FR-LIVE-17 |

Lessons of type `live_link` point at a session, so cohort classes appear inside the course player too.

## Eligibility rules

`can_register(user, session)`:
- `public`: anyone, including logged-out guests with name and email. This is the webinar lead-capture path (FR-WEB-07).
- `registered`: any logged-in, verified user.
- `course` / `bundle`: an active enrolment in that course, or ownership of that bundle (module 06).
- Status must be `scheduled`, and the session must not be at capacity: count registrations with `status = registered` under `SELECT ... FOR UPDATE` on the session row.

`can_join(user, session)`: registered (or eligible for course sessions), `now >= starts_at − join_reveal_min`, and `now <= starts_at + duration`.

## API

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /api/live/sessions` | optional | upcoming list with filters (type, free); `registered: bool` per session when logged in |
| `GET /api/live/sessions/{slug}` | optional | details, seats left, eligibility, `registered`, materials (`before` ones), recording availability |
| `POST /api/live/sessions/{slug}/register` | optional (guests send name + email + marketing consent) | creates the registration; guests also create a `webinar` lead |
| `DELETE /api/live/sessions/{slug}/register` | user | cancel |
| `GET /api/live/sessions/{slug}/join` | user | if `can_join` → `{join_url}`; else 403 with `opens_at` |
| `GET /api/live/sessions/{slug}/calendar.ics` | optional | ICS file (`text/calendar`) |
| `GET /api/me/sessions` | user | registered upcoming and past sessions, with recordings |
| `GET /api/live/sessions/{slug}/recording` | eligible user | playback payload (signed Mux token) per BR-09 |
| Staff: `POST/PATCH /api/studio/sessions`, `POST /api/studio/sessions/{id}/cancel` (`{reason}`), `POST /api/studio/sessions/{id}/reschedule` (`{starts_at}`), `GET /api/studio/sessions/{id}/registrations` (+ CSV), `PATCH /api/studio/registrations/{id}` (mark attended) | `session.manage` / own | |

## Backend steps

1. Create the models and migration.
2. **Registration service:** eligibility check → lock the session row → capacity check (`session_full` error) → upsert the registration (re-registering after a cancel reactivates it) → enqueue the "registration confirmed" email with the ICS attached.
3. **ICS generation:** build a VEVENT by hand or with the `icalendar` package: `UID = session_id@<domain>`, DTSTART/DTEND in UTC, SUMMARY, DESCRIPTION with the session page URL (**not** the join link), and `SEQUENCE` incremented on reschedule. Google Calendar link: `https://calendar.google.com/calendar/render?action=TEMPLATE&text=...&dates=YYYYMMDDTHHMMSSZ/...&details=...`.
4. **Reminder task** (beat, every 5 min) `send_session_reminders`:
   - Sessions starting in the next 24 h ± 5 min with `reminder_24h_sent_at` null: email all registrants, then set the timestamp.
   - Same for 1 h with `reminder_1h_sent_at`.
   - The reminder email links to the session page, where the Join button appears at reveal time. The join URL isn't emailed, which keeps it from being forwarded.
5. **Status task** (beat, every 5 min): `scheduled → live` at start, `live → ended` at start + duration.
6. **Cancel / reschedule:** update the session, email all registrants (with an updated ICS for reschedule), and reset the reminder flags on reschedule. Write an audit log (FR-LIVE-18).
7. **Recording:** staff upload the recording through the module 05 video upload, or paste a URL. When attached, email registrants "Recording available" (FR-LIVE-13). Recordings play only through the access-checked endpoint (BR-09).
8. **Zoom automation (stretch):** a Server-to-Server OAuth app. `POST https://api.zoom.us/v2/users/me/meetings` on session create fills `join_url`. Webhooks `meeting.ended` and `recording.completed` can later automate status and recordings.

## Frontend steps

1. **`/live` (public):** upcoming sessions as a list (FR-LIVE-06 list view) grouped by date. Cards show type badge, title, host, date and time in the viewer's time zone (with "IST" shown), duration, free/included label, seats left when capacity is set, and a Register / Registered state.
2. **`/live/:slug`:** details, hosts, agenda, materials, and a registration panel:
   - Guest (public webinars): name, email, marketing opt-in → success screen with Add to Google Calendar and Download .ics.
   - Logged-in users: one-click register.
   - Ineligible: "Included in <course>" with a link.
   - Registered: a countdown. The **Join** button activates at reveal time by calling the join endpoint and opening the link in a new tab.
   - Ended with a recording: an embedded player for eligible users.
3. **`/sessions` (learner):** Upcoming and Past tabs; recordings in Past.
4. **Dashboard widget:** next 3 registered sessions with countdowns (module 06).
5. **Studio sessions editor:** form with date-time picker in IST, type, access rule (with course/bundle picker), capacity, join URL, hosts, materials; registrations table with "mark attended" and CSV export; cancel/reschedule dialogs with a reason; recording upload.
6. Show the time zone everywhere using `Intl.DateTimeFormat` with the user's zone, falling back to IST (FR-LIVE-09).

## Tests

- Capacity: two concurrent registrations for the last seat produce one success and one `session_full`.
- Course-only sessions reject non-enrolled users.
- The join URL is absent from list and detail responses and only returned inside the reveal window.
- The reminder task sends once per window even if run twice.
- Reschedule resets flags and bumps the ICS `SEQUENCE`.
- Guest registration creates a lead and respects the marketing consent value.
- Recording access is denied to non-registered users for course sessions.

## Done when
- [ ] A free webinar takes guest registrations, sends confirmation and 24 h / 1 h reminders, and reveals Join 15 minutes before start
- [ ] A course live class shows inside the course and only enrolled learners can join
- [ ] Cancel and reschedule email all registrants
- [ ] The recording is playable afterwards only by eligible learners

# 08 · Assessments and certificates

**Day:** 8
**Goal:** quizzes inside courses, and certificates issued automatically when completion criteria are met, with a public verification page.
**BRD:** FR-ASM-01, FR-ASM-03; FR-CERT-01 to -06; BR-04; UJ-03

## Scope

| In | Deferred |
|---|---|
| Quiz builder, question types (single choice, multiple choice, true/false, short answer exact match), pass mark, attempt limit, time limit, randomised order, explanations after submit, CSV question import; completion rules; certificate PDF with QR; public verification; LinkedIn button; admin name correction and reissue | Assignments and grading (FR-ASM-04/05: post-launch), question banks with random draw, advanced types (P2), proctoring (P2), revocation UI (P2; do it in the DB if needed), custom certificate template editor (one coded template at launch) |

## Data model

| Table | Key columns | Notes |
|---|---|---|
| `quizzes` | `id`, `course_id`, `title`, `instructions`, `pass_pct` (default 60), `max_attempts` (null = unlimited), `time_limit_s` (nullable), `shuffle_questions`, `shuffle_options`, `show_answers` (`never` / `after_submit` / `after_pass`), `counts_for_completion` (bool) | linked from `lessons.quiz_id` |
| `quiz_questions` | `id`, `quiz_id`, `type` (`single` / `multiple` / `true_false` / `short_text`), `prompt` (markdown), `explanation`, `points` (default 1), `sort_order`, `accepted_answers` (text[], for short_text; compared case-insensitively and trimmed) | |
| `quiz_options` | `id`, `question_id`, `text`, `is_correct`, `sort_order` | |
| `quiz_attempts` | `id`, `quiz_id`, `user_id`, `started_at`, `deadline_at`, `submitted_at`, `score_points`, `max_points`, `score_pct`, `passed`, `question_order` (uuid[]), `option_orders` (jsonb) | |
| `quiz_answers` | `attempt_id`, `question_id` (composite PK), `selected_option_ids` (uuid[]), `text_answer`, `is_correct`, `points_awarded` | |
| `certificates` | `id`, `certificate_no` (unique, e.g. `OA-C-7K3M9Q2X`), `user_id`, `course_id` or `bundle_id`, `type` (`completion` / `learning_path` / `participation`), `recipient_name`, `course_title_snapshot`, `hours`, `issued_at`, `status` (`valid` / `revoked`), `revoked_reason`, `pdf_s3_key`, `name_corrections_used` (0 or 1) | unique (`user_id`, `course_id`) where `course_id` is set |

## Completion criteria (BR-04)

A course certificate is issued when all of these hold:
1. Every non-archived lesson is `completed` (lesson progress).
2. Every quiz with `counts_for_completion` has at least one passed attempt.
3. (Later) Assignments submitted and minimum live attendance. Make the rule a function, `completion.is_complete(user, course)`, so these can be added.

A learning-path certificate is issued when the learner holds valid certificates for every course in the bundle and `bundles.is_learning_path` is true.

## API

| Method & path | Auth | Purpose |
|---|---|---|
| `POST /api/learn/quizzes/{id}/attempts` | enrolled | start: checks attempt limit; returns questions without correct flags, in the attempt's shuffled order, plus `deadline_at` |
| `GET /api/learn/quiz-attempts/{id}` | owner | resume an in-progress attempt (refresh-safe) |
| `PUT /api/learn/quiz-attempts/{id}/answers/{question_id}` | owner | autosave one answer |
| `POST /api/learn/quiz-attempts/{id}/submit` | owner | grade; returns score, passed, and per question correctness and explanations per `show_answers` |
| `GET /api/learn/quizzes/{id}/summary` | enrolled | attempts used, best score, passed, can retry |
| `GET /api/me/certificates` | user | list |
| `GET /api/certificates/{certificate_no}/pdf` | owner | 302 to presigned PDF |
| `GET /api/verify/{certificate_no}` | public, rate-limited | `{valid, recipient_name, course_title, issued_at, hours, status}`; no email or other personal data |
| Studio: `POST/PATCH/DELETE /api/studio/quizzes`, `/questions`, `/options`; `POST /api/studio/quizzes/{id}/import` (CSV) | `course.manage` / own | builder |
| Admin: `POST /api/admin/certificates/{id}/correct-name` | `user.manage` | `{new_name}` → reissue PDF, increment `name_corrections_used`, audit log (FR-CERT-06) |

## Backend steps

1. Create the models and migration.
2. **Starting an attempt:**
   - If an in-progress attempt exists that hasn't passed its deadline, return it.
   - Otherwise enforce `max_attempts` and create the attempt, storing the shuffled question and option order so a refresh shows the same order.
   - `deadline_at = started_at + time_limit_s`.
3. **Grading:**
   - `single` and `true_false`: correct if the one chosen option is correct.
   - `multiple`: correct only if the selected set equals the correct set exactly (no partial credit at MVP).
   - `short_text`: correct if the normalised answer matches any accepted answer.
   - Submissions after `deadline_at + 30 s` grace are graded with the answers saved so far. The beat task `auto_submit_expired_attempts` (every 5 min) closes abandoned timed attempts.
   - After grading, mark the quiz lesson completed in `lesson_progress` if `passed`, which can trigger certificate checking (module 06).
4. **Correct answers are never sent** before submission. Explanations are sent only per `show_answers`.
5. **CSV import:** columns `type, prompt, option_1..option_6, correct (e.g. "1" or "1;3"), explanation, points`. Validate every row and report all errors at once with row numbers. Import in one transaction.
6. **Certificate issuance** (Celery `check_and_issue(user_id, course_id)`, idempotent):
   - Return if `is_complete` is false or a certificate already exists.
   - Generate `certificate_no`: `OA-C-` plus 8 characters of Crockford base32 from a random value. Retry on collision.
   - `recipient_name` comes from `users.full_name` at issue time.
   - `hours` = `ceil(total_duration_s / 3600)`, or an admin override on the course.
   - Render the PDF: Jinja2 HTML → WeasyPrint, A4 landscape. Include the logo, recipient name, course title, hours, issue date, certificate number, signature image(s), and a QR code (`qrcode` library, embedded as a PNG data URI) linking to `https://<domain>/verify/<certificate_no>`.
   - Upload to S3, save the row, and enqueue a "certificate issued" email (module 10).
   - Then check whether any learning path containing this course is now complete.
7. **LinkedIn "Add to profile" URL:** `https://www.linkedin.com/profile/add?startTask=CERTIFICATION_NAME&name=<course>&organizationName=One%20Academy&issueYear=<y>&issueMonth=<m>&certUrl=<verify url>&certId=<no>` (FR-CERT-04).

## Frontend steps

1. **Quiz lesson view (in the player):**
   - Before starting: instructions, number of questions, pass mark, time limit, attempts used, best score, and a Start button.
   - During: one question per screen on mobile and a list on desktop, with a progress indicator, a timer (turns warning-coloured in the last minute), answers autosaved on change, and Submit with a confirmation if unanswered questions remain.
   - Result: score and pass/fail, per-question review with explanations (per setting), and Retry if allowed.
2. **Quiz builder (studio):** quiz settings form, question list with drag ordering, a question editor per type (options with "correct" toggles), CSV import with an error table, and a preview.
3. **Certificates (`/certificates`):** cards with course, date, Download PDF, Add to LinkedIn, Copy verification link.
4. **Course completion moment:** when progress hits 100% in the player, show a celebration panel with "Your certificate is being prepared" and poll until it's issued.
5. **Verify page (`/verify/:certificateNo`, public, client-rendered):** valid state (name, course, date, hours, a "Verified by One Academy" mark), revoked state, or not found. Also a manual lookup form at `/verify`.

## Tests

- Attempt limit enforced; resuming returns the same order; late submission is graded with saved answers.
- `multiple` needs an exact set match; `short_text` normalisation works.
- The start response contains no `is_correct` or `accepted_answers`.
- CSV import reports all bad rows and imports nothing when any row fails.
- Certificate is issued once at 100% plus passed quizzes; not issued if a counted quiz isn't passed.
- The learning-path certificate is issued after the last course certificate.
- The verify endpoint returns no email; revoked shows as revoked; rate limit applies.
- Name correction is allowed once, reissues the PDF and writes an audit log.

## Done when
- [ ] A learner completes all lessons, passes the quiz, and gets a certificate PDF with a working QR code within a minute
- [ ] `/verify/<no>` confirms it publicly
- [ ] Staff can build a quiz by hand and by CSV import

# 19 · Assignments, grading and course tools

**Phase:** post-launch (P1 deferred). Target: month 2–3.
**Goal:** practical assignments with submission, rubric grading and feedback; a gradebook; plus the remaining P1 course features left out of the MVP: prerequisites, richer drip, course announcements and cohort deadlines.
**BRD:** FR-ASM-04, -05, -08; FR-ASM-06, -07, -09 (P2); FR-CRS-14 (full drip), -15 (prerequisites), -16 (announcements); FR-CRS-01b (cohort deadlines); FR-INS-14, -15; FR-CERT-01 (assignments in completion criteria); content standard "at least one practical assignment" (§19)

## Scope

| In | Deferred |
|---|---|
| Assignment lesson type, submission (file / text / link), due dates (absolute or relative to enrolment), resubmission rules, rubric grading, written feedback and annotated file, gradebook with CSV export, grading queue for instructors/TAs, assignments in certificate criteria; prerequisites (course and lesson); drip by date / days / previous completion; announcements (in-course + email); cohort schedules | Peer review (P2), plagiarism/AI check (P2, third-party), pre/post assessments (P2), proctored final exams (P2), late penalties beyond a flag |

## Data model

| Table | Key columns | Notes |
|---|---|---|
| `assignments` | `id`, `course_id`, `title`, `instructions` (markdown), `attachment_file_ids`, `submission_types` (text[]: `file`, `text`, `link`), `allowed_file_types`, `max_file_mb`, `due_mode` (`none` / `absolute` / `days_after_enrolment`), `due_at`, `due_days`, `max_score`, `pass_score`, `rubric_id`, `allow_resubmission`, `max_submissions`, `counts_for_completion` | `lessons.assignment_id` links it |
| `rubrics` | `id`, `course_id`, `title`, `criteria` (jsonb: `[{name, description, levels: [{label, points, description}]}]`) | reusable within a course |
| `submissions` | `id`, `assignment_id`, `user_id`, `attempt_no`, `text_body`, `link_url`, `file_ids`, `submitted_at`, `is_late`, `status` (`submitted` / `grading` / `graded` / `returned_for_resubmission`), `grader_id`, `graded_at`, `score`, `rubric_scores` (jsonb), `feedback` (markdown), `feedback_file_id`, `passed` | unique (`assignment_id`, `user_id`, `attempt_no`) |
| `lesson_prerequisites` | `lesson_id`, `requires_lesson_id` | |
| `course_prerequisites` | `course_id`, `requires_course_id` | |
| `lessons` | extend drip: `drip_mode` (`none` / `date` / `days_after_enrolment` / `after_previous`), `drip_date`, `drip_days` | replaces MVP `drip_days` |
| `cohorts` | `id`, `course_id`, `name`, `starts_at`, `ends_at`, `enrolment_closes_at`, `capacity` | cohort-based courses (FR-CRS-01b) |
| `cohort_members` | `cohort_id`, `user_id` | assigned at purchase (product variant per cohort) |
| `announcements` | `id`, `course_id`, `cohort_id` (nullable), `title`, `body`, `author_id`, `published_at`, `email_sent_at` | FR-CRS-16 |

For cohort courses, absolute drip dates and due dates can be set per cohort (`cohort_overrides` jsonb on lessons/assignments keyed by cohort ID).

## Access and completion changes

- `access.can_view_lesson` adds: prerequisite lessons completed (`locked_prerequisite`), drip per `drip_mode` (`after_previous` = previous lesson in order completed), cohort membership and cohort start for cohort courses.
- Course prerequisites are enforced at **purchase** (warning, can still buy) and at **first lesson open** (locked with "Complete <course> first").
- `completion.is_complete` adds: every assignment with `counts_for_completion` has a passed submission (FR-CERT-01).

## API (main endpoints)

| Method & path | Purpose |
|---|---|
| `GET /api/learn/assignments/{id}` | instructions, due date for this learner, my submissions and feedback |
| `POST /api/learn/assignments/{id}/submissions` | submit (file uploads via presign first); checks type, size, attempts, deadline (late allowed and flagged) |
| `GET /api/staff/grading?course=&status=&due=` | grading queue (FR-INS-14) |
| `GET /api/staff/submissions/{id}`, `POST .../grade` | `{rubric_scores, score, feedback, feedback_file_id, return_for_resubmission}` |
| `GET /api/staff/courses/{id}/gradebook` (+ `.csv`) | learners × quizzes and assignments with scores and status (FR-ASM-08) |
| Studio: assignments, rubrics, prerequisites, drip settings, cohorts CRUD | |
| `POST /api/staff/courses/{id}/announcements`, `GET /api/learn/courses/{slug}/announcements` | FR-CRS-16, FR-INS-15 |

## Backend steps

1. Migrations; data migration converting MVP `drip_days` to `drip_mode = days_after_enrolment`.
2. Extend access and completion services, with tests for every new lock reason.
3. Submission service: validation, attempt counting, late flag, scan uploaded files (module 05 ClamAV), notify graders (round-robin among course staff like module 16).
4. Grading service: rubric score totals must equal `score` when a rubric is used; `passed = score >= pass_score`; on pass, mark the assignment lesson complete (may trigger a certificate); notify learner (`assignment.graded`).
5. Reminders: beat task daily, "assignment due in 2 days" for learners without a submission.
6. Announcements: create → in-app notification for enrolled learners (or cohort) and an email batch through module 18's `notify` (respecting the `learning` category).
7. Cohorts: product variants per cohort in module 07; fulfilment adds `cohort_members`; capacity enforced with row locks; cohort access ends `cohort.ends_at + course.access_days_after_cohort` (FR-CRS-17 "cohort end + 3 months").
8. Gradebook export streaming CSV.

## Frontend steps

1. **Assignment lesson view:** instructions and attachments, due date (with "late" warning), submission form per allowed type with upload progress, submission history, feedback panel (rubric table, score, comments, annotated file), resubmit button when allowed.
2. **Player sidebar:** lock icons with reason tooltips (prerequisite, drip date, cohort not started).
3. **Grading queue** (`/teach/grading`): filters, SLA-like "waiting since"; grading screen split view (submission left, rubric and feedback right), keyboard next/previous.
4. **Gradebook:** sticky-header table, filter by cohort, CSV export.
5. **Studio:** assignment editor, rubric builder (criteria × levels grid), prerequisites picker, drip mode per lesson, cohort manager with dates and capacity, announcements composer.
6. **Course page:** cohort picker with dates and seats left for cohort courses.

## Tests

- Submission rejects disallowed types and oversize files; attempt limit enforced; late flagged after due (absolute and relative-to-enrolment, with freezegun).
- Grading with rubric: totals consistent; pass marks lesson complete and can trigger a certificate.
- Prerequisite and each drip mode lock and unlock correctly; cohort lessons locked before cohort start.
- Only course staff can see and grade submissions for their courses.
- Announcement reaches only enrolled learners (or the cohort).
- Cohort capacity holds under concurrent purchases.

## Done when
- [ ] Each launch course has at least one practical assignment learners can submit and staff can grade with a rubric
- [ ] Certificates wait for passed assignments where configured
- [ ] A cohort course runs with fixed dates, dated drip, deadlines and announcements

# 03 · Profile and roadmap

**Day:** 7
**Goal:** collect each scholar's PhD stage and context at first login, and show the PhD journey roadmap publicly and personalised, with a "recommended next step" on the dashboard.
**BRD:** FR-PROF-01, -02, -03, -06 (recommended next step); FR-ROAD-01, -02, -03; UJ-02; differentiator D-01

## Scope

| In | Deferred |
|---|---|
| Onboarding questionnaire, profile page, admin-configurable stages (seeded 0–7), public roadmap, personal roadmap with progress, next-step recommendation | Stage checklists and personal timeline (P2), discipline-specific roadmaps (P2), AI-personalised roadmap (P3), public profiles and badges (P2) |

## Data model

| Table | Key columns | Notes |
|---|---|---|
| `phd_stages` | `id`, `number` (0–7, unique), `slug`, `title`, `summary`, `outcomes` (jsonb list of strings), `sort_order`, `is_active` | seeded from FR-ROAD-01 |
| `scholar_profiles` | `user_id` (PK, FK users), `discipline`, `status` (`aspirant`, `year_1` … `year_5_plus`, `thesis_writing`, `submitted`), `current_stage_id`, `mode` (`full_time` / `part_time`), `institution`, `research_topic`, `methodology` (`quantitative` / `qualitative` / `mixed` / `undecided`), `tools_known` (text[]), `challenges` (text[]), `goals` (text[]), `bio`, `orcid`, `google_scholar_url`, `linkedin_url`, `researchgate_url` | one per user |

Courses and bundles carry a `stage_id` (module 04), which links content to the roadmap.

**Seed stages**

| # | Title | Example outcomes |
|---|---|---|
| 0 | Pre-PhD | Prepare for entrance and interview; draft a proposal |
| 1 | Getting started | Plan the PhD; manage references; choose a researchable topic |
| 2 | Literature review | Search databases systematically; build a literature matrix; identify a research gap |
| 3 | Research design | Choose a methodology; plan sampling; write hypotheses; design a questionnaire |
| 4 | Coursework and synopsis | Complete UGC coursework and RPE; write a synopsis |
| 5 | Data collection and analysis | Collect data; analyse with SPSS, AMOS, SmartPLS or NVivo |
| 6 | Writing and publishing | Write papers; choose genuine journals; respond to reviewers |
| 7 | Thesis and viva | Structure the thesis; check similarity; prepare for the viva |

## Option lists

Keep these in `app/modules/profile/options.py` and expose them via `GET /api/profile/options`, so the UI and validation share one source:
- Disciplines: Management, Commerce, Economics, Education, Psychology, Sociology, Other social sciences, Other
- Tools: SPSS, AMOS, SmartPLS, R, Python, NVivo, ATLAS.ti, Excel, Zotero, Mendeley, VOSviewer
- Challenges: choosing a topic, finding literature, research design, statistics, qualitative analysis, academic writing, publishing, motivation and time, supervisor relationship
- Goals: complete coursework, write synopsis, publish a paper, finish thesis, prepare for viva, build analysis skills

## API

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /api/profile/options` | public | option lists above |
| `GET /api/roadmap` | public | active stages in order, each with outcomes and published courses and bundles (cards) |
| `GET /api/me/profile` | user | scholar profile |
| `POST /api/me/onboarding` | user | full questionnaire; creates the profile, sets `users.onboarded_at` |
| `PATCH /api/me/profile` | user | partial update; changing `current_stage_id` updates recommendations (FR-PROF-03) |
| `GET /api/me/roadmap` | user | stages with per-course ownership and progress, `current_stage_id`, and `next_step` |
| `PUT /api/admin/stages/{id}` | `course.manage` | edit title, summary, outcomes, order, active flag |

## Backend steps

1. Create the models and migration. Seed `phd_stages` in a data migration so every environment has them.
2. **Status → stage mapping** (used to pre-fill stage when the learner picks a status): aspirant → 0, year_1 → 1, year_2 → 3, year_3 → 5, year_4 → 6, thesis_writing → 7, submitted → 7. The learner can override it on the same step.
3. **Onboarding service:** validate every option value against the lists, then upsert the profile and set `onboarded_at`. It's idempotent: re-submitting updates the profile.
4. **Public roadmap query:** stages → published courses and bundles with `stage_id`, ordered by `sort_order`. Cache in Redis for 5 min under `roadmap:public`. Clear it when a course, bundle or stage changes.
5. **Personal roadmap:** the public roadmap plus, per course, `owned` (active enrolment) and `progress_pct` (module 06), and per stage `completed_courses / total_courses`.
6. **Next-step rule** (simple and predictable for MVP):
   1. If the learner has an in-progress course, return "Continue <course>" (resume link).
   2. Otherwise, return the first published course in the current stage they don't own ("Start <course>").
   3. Otherwise, the first unowned course in the next stage.
   4. Otherwise, null (dashboard shows the catalogue).

## Frontend steps

1. **`/onboarding`:** a four-step form with a progress indicator. Each step validates before moving on. It must be completable in under a minute (NFR-11).
   1. About you: discipline, status, full- or part-time, institution
   2. Your research: stage (pre-filled from status), methodology, topic (optional)
   3. Skills: tools known (multi-select chips)
   4. Goals: challenges and goals (multi-select chips)
   On submit, redirect to `/dashboard` with the roadmap visible.
2. **`AppLayout` guard:** logged-in users without `onboarded` go to `/onboarding`, except on `/account` and `/onboarding/*`.
3. **`/roadmap` (public, pre-rendered):** a vertical timeline of stages 0–7. Each stage shows its title, summary, outcomes and course and bundle cards. Add a CTA "Find your stage" that leads to signup.
4. **`/my-roadmap`:** the same timeline with the current stage highlighted, an owned/progress badge on course cards, and a per-stage progress bar. Add a "Change my stage" control, which PATCHes the profile.
5. **Dashboard "Next step" card:** uses `next_step` from `/api/me/roadmap`.
6. **`/account` → Research profile tab:** edit all profile fields and academic links.

## Tests

- Onboarding rejects unknown option values and sets `onboarded_at`.
- Status pre-fill mapping is correct for each status.
- The next-step rule follows its four branches in order.
- The public roadmap excludes draft and archived courses.
- Changing the stage changes `next_step`.

## Done when
- [ ] A new user is sent to onboarding, finishes it in four steps and lands on the dashboard with a next step
- [ ] `/roadmap` is pre-rendered with all stages and published courses
- [ ] `/my-roadmap` shows the current stage and progress
- [ ] An admin can edit stage text, and the public roadmap updates after cache expiry or rebuild

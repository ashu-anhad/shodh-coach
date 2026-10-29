# 21 · Community and peer learning

**Phase:** P2. Target: month 5–7.
**Goal:** forums, cohort spaces, accountability groups, writing challenges, a member directory and direct messages, with moderation strong enough to meet IT Rules obligations for user-generated content.
**BRD:** FR-COM-01 to -09, -11 (P2); FR-COM-10 (P3); FR-PROF-04, -05; FR-ADM-23; LEG-02; differentiator D-04; risk R-10

## Scope

| In | Deferred |
|---|---|
| Spaces (general, per course, per stage, per discipline, per tool, per cohort), posts with types and tags, replies, upvotes, best answer, attachments, mentions, accountability groups with weekly goals and check-ins, writing challenges with daily word logs and streaks, opt-in member directory, DMs with block/report, moderation queue, keyword filters, suspensions, guidelines acceptance, notification digests, community events (link to module 09 sessions) | Collaboration board (P3), real-time chat rooms, reactions beyond upvote, rich embeds |

## Data model

| Table | Key columns | Notes |
|---|---|---|
| `community_spaces` | `id`, `slug`, `name`, `type` (`general` / `course` / `stage` / `discipline` / `tool` / `cohort` / `group`), `ref_id`, `visibility` (`all_members` / `enrolled` / `cohort` / `members_of_group`), `is_archived` | course spaces auto-created on publish |
| `community_posts` | `id`, `space_id`, `author_id`, `type` (`question` / `discussion` / `resource` / `win`), `title`, `body` (markdown), `tags` (text[]), `status` (`visible` / `hidden` / `removed` / `pending_review`), `upvote_count`, `reply_count`, `best_reply_id`, `last_activity_at`, `search_vector` | |
| `community_replies` | `id`, `post_id`, `author_id`, `parent_reply_id` (one level of nesting), `body`, `status`, `upvote_count` | |
| `community_votes` | `user_id`, `target_type`, `target_id` | unique |
| `community_attachments` | `target_type`, `target_id`, `file_id` | scanned (module 05) |
| `community_mentions` | `target_type`, `target_id`, `mentioned_user_id` | |
| `community_reports` | `id`, `reporter_id`, `target_type` (`post` / `reply` / `message` / `user`), `target_id`, `reason`, `details`, `status` (`open` / `actioned` / `dismissed`), `handled_by`, `handled_at`, `action` | |
| `community_sanctions` | `id`, `user_id`, `type` (`warning` / `mute` / `suspend` / `ban`), `until`, `reason`, `created_by` | |
| `keyword_filters` | `pattern`, `action` (`block` / `hold_for_review`) | |
| `study_groups` | `id`, `name`, `space_id`, `max_members` (4–6), `stage_id`, `discipline`, `meeting_slot`, `status` | FR-COM-04 |
| `study_group_members`, `group_goals` (`group_id`, `user_id`, `week_start`, `goal_text`, `status`), `group_checkins` (`goal_id`, `note`, `progress`) | | |
| `writing_challenges` | `id`, `title`, `starts_on`, `ends_on`, `daily_target_words` | FR-COM-05 |
| `challenge_participants`, `word_logs` (`challenge_id`, `user_id`, `date`, `words`) | | streak = consecutive days meeting the target |
| `direct_threads`, `direct_messages`, `user_blocks` | | FR-COM-07 |
| `scholar_profiles` | add `is_public`, `directory_opt_in`, `directory_fields` | FR-PROF-04, FR-COM-06 (private by default) |

## Rules

- **Access:** must accept Community Guidelines once (`consents` type `community_guidelines`). Course spaces need an active enrolment; cohort spaces need cohort membership.
- **Anti-spam:** new members (account < 3 days or no purchase) are limited to 3 posts/day and links are held for review; rate limits on posts, replies and DMs.
- **Keyword filters:** `block` rejects with a message; `hold_for_review` sets `pending_review`.
- **Reports:** 3 distinct reports on one item auto-hide it pending review.
- **Grievance timelines (LEG-02):** acknowledge user complaints within 24 h and resolve within the period the IT Rules set (confirm the current timeline with legal); the moderation queue shows report age.
- **DMs:** only between members who share a space or follow each other's directory profile; blocked users can't message; DMs can be reported.
- **Academic integrity:** guidelines forbid selling or requesting ghost-writing; a keyword list catches common phrases ("write my thesis", "assignment help paid") and holds them (ETH-03, R-03).

## API (main endpoints)

`/api/community/spaces`, `/spaces/{slug}/posts` (list with sort: active, new, top, unanswered), `/posts` CRUD, `/posts/{id}/replies`, `/votes`, `/posts/{id}/best-reply`, `/reports`, `/groups` (join/leave/goals/check-ins), `/challenges` (join, log words, leaderboard opt-in), `/directory` (search by discipline, topic, method, institution), `/dm/threads`, `/dm/threads/{id}/messages`, `/blocks`; admin `/api/admin/community/reports`, `/sanctions`, `/keyword-filters` (permission `community.moderate`, also grantable to TAs for their course spaces).

## Backend steps

1. Migrations; permission `community.moderate`; auto-create spaces for courses, stages, disciplines, tools and cohorts.
2. Post/reply services with markdown sanitisation, mention parsing (`@username` → notification), keyword filter check, attachment scan, counters updated transactionally.
3. Moderation services: report intake, auto-hide threshold, actions (hide, remove, restore, sanction), every action audited.
4. Study groups: matching helper suggests groups by stage and discipline; weekly beat task opens a new goal week Monday 9 am IST and reminds members who haven't set goals; Friday check-in reminder.
5. Writing challenges: daily log endpoint (one entry per day, editable same day), streak calculation, optional leaderboard (opt-in only).
6. DMs: thread creation rules, blocks, rate limits; plain polling every 20 s at first (WebSocket later if needed).
7. Digests (FR-COM-11): daily or weekly email/in-app digest of replies, mentions and top posts in followed spaces, via module 18 `notify` (category `community`).
8. Search: Postgres FTS over posts and replies in spaces the user can see.

## Frontend steps

1. **`/community`:** left nav of spaces (joined first), feed with filters (type, tag, unanswered), "New post" composer with type picker, markdown editor, tags, attachments.
2. **Post page:** body, replies (one nesting level), upvotes, "Mark as best answer" for the author or staff, report menu, mention autocomplete.
3. **Course player:** a "Discussion" link to the course space.
4. **Study groups:** browse/join, group page with members, this week's goals, check-ins, scheduled meeting slot.
5. **Writing challenge:** join, daily word log, streak calendar heatmap, optional leaderboard.
6. **Directory:** search and filters; profile cards for opted-in members; "Message" button when allowed.
7. **DMs:** inbox and thread views, block and report.
8. **Moderation queue** (`/admin/community`): reports sorted by age with SLA colour, preview, actions with reason, user sanction history.
9. **Profile:** public toggle (default off), badges, certificates and streaks (FR-PROF-05).

## Tests

- Non-enrolled users can't read or post in course spaces; cohort spaces restricted to cohort members.
- Keyword filters block and hold correctly; integrity phrases held.
- Three reports auto-hide; restore works; actions audited.
- New-member limits and link holds apply.
- Blocked users can't DM; DM eligibility rule enforced.
- Streak calculation across month boundaries and missed days.
- Search never returns posts from spaces the user can't see.

## Done when
- [ ] Learners discuss in course and stage spaces, mark best answers and get digest emails
- [ ] Accountability groups run weekly goals and check-ins
- [ ] A 30-day writing challenge tracks streaks
- [ ] Moderators clear the report queue inside the grievance timelines, with every action audited

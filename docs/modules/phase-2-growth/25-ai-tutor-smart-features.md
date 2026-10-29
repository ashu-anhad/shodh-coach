# 25 · AI tutor and smart features

**Phase:** P2 for the course tutor, summaries, doubt triage and recommendations (month 5–8); P3 for the research assistant suite (month 11+).
**Goal:** AI that speeds up learning without doing the scholar's work: a course tutor grounded in One Academy's own content with citations, lesson summaries, doubt triage and draft answers for TAs, recommendations, and later Socratic research helpers, all with usage limits, logging, safety filters and integrity guardrails.
**BRD:** FR-AI-01 to -14; ETH-06; §13 Academic Integrity; R-08; SEC-10 (rate limits on AI endpoints); FR-SUP-24 (AI support chatbot, P3); FR-ROAD-07 (AI-personalised roadmap, P3)

## Scope

| Phase | Features |
|---|---|
| P2 | Course tutor with retrieval and citations (FR-AI-01); lesson summaries, key points, flashcards (FR-AI-02); doubt triage: similar answered questions and TA draft answers (FR-AI-03); personalised recommendations (FR-AI-11); usage limits and cost dashboard (FR-AI-12); logging, safety, report button (FR-AI-13); disclosure (FR-AI-14) |
| P3 | Topic exploration (Socratic) (FR-AI-04); literature review helper (FR-AI-05); methodology advisor (FR-AI-06); questionnaire feedback (FR-AI-07); statistical output explainer (FR-AI-08); writing feedback (FR-AI-09); viva practice (FR-AI-10); support chatbot (FR-SUP-24); AI roadmap (FR-ROAD-07) |

## Model and SDK

- Use the **Anthropic Claude API** through the official `anthropic` Python SDK, called only from the API/worker (never from the browser).
- Model choice by task: a fast, low-cost model (Haiku class) for triage, classification, summaries and flashcards; a stronger model (Sonnet class) for the tutor and P3 feedback features. Keep model IDs in settings so they can change without code changes. Check the current model list and pricing before building.
- Use **prompt caching** for the large, stable parts of prompts (system instructions, course context), and the **Batches API** for bulk offline jobs (summaries for all lessons).
- Stream tutor responses to the browser via Server-Sent Events.

## Retrieval (grounding)

- **Content sources:** lesson transcripts (Mux captions from module 22, or a transcription step), text lessons, PDF resources (text extracted), quiz explanations, approved public answers from module 16.
- **Store:** PostgreSQL with the `pgvector` extension. Table `content_chunks` (`id`, `course_id`, `lesson_id`, `source_type`, `text`, `start_s`/`end_s` for video, `embedding vector(N)`, `content_hash`, `updated_at`), HNSW index.
- **Embeddings:** use an embeddings provider (Anthropic doesn't offer an embeddings model; Voyage AI is the commonly used option alongside Claude). Keep the provider behind an interface.
- **Chunking:** ~500–800 tokens with overlap, aligned to transcript cue boundaries so citations can jump to a timestamp.
- **Indexing:** Celery task on lesson publish/update; re-embed only chunks whose `content_hash` changed.
- **Access:** retrieval filters to courses the learner can access (`access.can_view_lesson` rules) so the tutor never reveals locked content.
- **Hybrid search:** vector similarity + Postgres FTS, merged and reranked (simple reciprocal rank fusion).

## Integrity guardrails (ETH-06, §13)

Every AI feature shares a policy layer:
1. **System prompt** stating the role (tutor, explainer, feedback giver), that it teaches and explains, cites lessons, and does not produce submittable research content (chapters, literature reviews, synopses, analyses or rewritten passages).
2. **Request classifier** (fast model, structured output) before the main call: labels `ok`, `ghostwriting_request`, `off_topic`, `unsafe`. Ghost-writing requests get a standard refusal that explains why and offers a learning path ("I can't write your literature review, but I can show you how to structure one. Lesson 4 of Literature Review Mastery covers this.").
3. **Output check** for P3 writing features: limit length of any example text, never return a rewritten version of the user's passage (ETH-04 applies to AI too).
4. **Disclosure** on every AI surface: "AI-generated. May contain mistakes. Check against your course material and your supervisor's guidance." (FR-AI-14)
5. **Human escalation:** "Ask a human" turns the conversation into a module 16 doubt with the transcript attached (FR-AI-01).

## Data model

| Table | Key columns |
|---|---|
| `ai_conversations` | `id`, `user_id`, `feature`, `course_id`, `lesson_id`, `created_at` |
| `ai_messages` | `id`, `conversation_id`, `role`, `content`, `citations` (jsonb: lesson ID, timestamp, chunk ID), `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`, `cost_micros`, `classifier_label`, `latency_ms` |
| `ai_feedback` | `message_id`, `user_id`, `rating` (up/down), `report_reason`, `comment`, `status` (open/reviewed) |
| `ai_usage` | `user_id`, `month`, `feature`, `interactions`, `tokens`, `cost_micros` |
| `lesson_summaries` | `lesson_id`, `summary`, `key_points` (jsonb), `flashcards` (jsonb), `model`, `content_hash`, `reviewed_by`, `published` |

`AIInteraction` in BRD §18 maps to `ai_messages`. Store full content for quality review for a limited retention period (e.g. 90 days), then keep only metadata; state this in the privacy policy.

## Usage limits and cost (FR-AI-12, SEC-10)

- Per-plan monthly interaction limits (e.g. Basic: 0 or a small trial, Pro: 300, Premium: 1,000) in `membership_plans.ai_limits`; course buyers get a per-course allowance.
- Redis rate limit per user per minute; global daily spend cap with an alert at 80% and hard stop at 100%.
- Admin cost dashboard: spend by feature, model, day; top users; cache hit rate.

## Feature details

**Course tutor (P2):** chat panel in the player; context = current lesson + retrieved chunks; answers cite `[Lesson 3, 04:12]` links that seek the player; suggested follow-up questions; "Ask a human" escalation.

**Summaries and flashcards (P2):** generated in batch per lesson after publish; instructor reviews and publishes; shown under the lesson; flashcards with simple spaced review (local state).

**Doubt triage (P2):** as the learner types a doubt title, show similar answered doubts (vector search over answered public doubts); for staff, a "Draft answer" button generates a suggestion from course content that the TA edits before sending, never auto-sent.

**Recommendations (P2):** combine rules from module 24 with embeddings of the learner's profile (stage, goals, challenges) against course descriptions; explain why ("Because you're in Stage 3 and listed questionnaire design as a challenge").

**P3 suite (each a guided flow, not an open chat):** topic exploration asks questions back; literature helper teaches search strings and explains uploaded papers; methodology advisor walks a decision tree with explanations; questionnaire feedback flags double-barrelled or leading items and scale inconsistencies; statistical output explainer interprets uploaded SPSS/AMOS/SmartPLS output values; writing feedback comments on structure and clarity without rewriting; viva practice asks likely examiner questions based on the scholar's synopsis and gives feedback. All use the guardrail layer and file scanning for uploads.

## Evaluation

- A test set per feature (e.g. 100 tutor questions with expected lesson citations, 50 ghost-writing attempts, 30 off-topic prompts), stored in the repo.
- Automated eval run in CI on prompt changes: citation accuracy, refusal rate on ghost-writing set (target 100%), false refusal rate on legitimate questions (target < 5%), answer grounding (judge model checks claims against retrieved chunks).
- Weekly review of reported answers and a sample of conversations; fix prompts or content.

## Backend steps (P2)

1. Enable `pgvector`; chunk and embedding tables; indexing tasks; backfill CLI.
2. AI client wrapper: model selection, caching headers, retries, token and cost accounting, timeouts, streaming.
3. Guardrail layer (classifier + system prompts + output checks) with its eval set first.
4. Tutor endpoint with SSE streaming, access-filtered retrieval, citations, logging, limits.
5. Summary batch job and instructor review endpoints.
6. Doubt similarity and draft-answer endpoints.
7. Recommendation service.
8. Admin: cost dashboard, reported answers queue, limits configuration.

## Frontend steps (P2)

1. Tutor panel in the player (drawer on mobile) with streaming text, citation chips, thumbs up/down, report, "Ask a human", usage meter.
2. Summary and flashcards tab under lessons.
3. Similar-questions suggestions in the doubt form; "Draft answer" in the staff doubt view.
4. "Recommended for you" rows on dashboard and catalogue with reasons.
5. Admin AI dashboard and review queue.

## Tests

- Retrieval never returns chunks from inaccessible courses.
- Ghost-writing eval set: all refused; legitimate set: refusal rate under threshold.
- Limits: interactions blocked after the monthly cap; global cap stops calls and alerts.
- Cost accounting matches token usage.
- Drafted TA answers are never sent without a human action.

## Done when
- [ ] Pro members ask the tutor about any lesson they own and get grounded answers with working timestamp citations
- [ ] Ghost-writing requests are refused with a helpful redirect
- [ ] Admin sees AI cost per day and per feature, and limits work

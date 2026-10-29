# 05 · Course builder and video

**Day:** 4
**Goal:** staff and instructors can create courses with a drag-and-drop curriculum, upload videos straight to Mux, attach files, and publish. Videos play only through signed, expiring tokens.
**BRD:** FR-INS-04, -05, -06, -08 (quiz link, module 08), -09, -10, -11; FR-ADM-07, -08, -09; FR-CRS-02, -03, -09, -20, -21; NFR-03; SEC-09, SEC-14

## Scope

| In | Deferred |
|---|---|
| Course and bundle CRUD, curriculum builder, lesson types (video, text, file, quiz link, live link, external link), Mux direct upload and webhook, signed playback, S3 uploads for files and images, preview as learner, status workflow, review step | Auto captions (P2), dynamic watermark and DRM (P2), PDF stamping with learner name (FR-CRS-24, add post-launch), bulk upload queue UI (single uploads in parallel are enough), instructor self-signup (P2) |

## Data model

| Table | Key columns | Notes |
|---|---|---|
| `video_assets` | `id`, `mux_upload_id`, `mux_asset_id`, `mux_playback_id`, `status` (`waiting_upload` / `processing` / `ready` / `errored`), `duration_s`, `aspect_ratio`, `max_resolution`, `error_message`, `uploaded_by` | one per uploaded video |
| `files` | `id`, `s3_key`, `filename`, `content_type`, `size_bytes`, `purpose` (`lesson_resource` / `thumbnail` / `avatar` / `instructor_photo`), `scan_status` (`pending` / `clean` / `infected`), `uploaded_by` | |
| `lesson_resources` | `lesson_id`, `file_id`, `sort_order` | downloadable resources per lesson (FR-CRS-09) |
| `course_reviews` | `id`, `course_id`, `submitted_by`, `status` (`pending` / `approved` / `changes_requested`), `notes`, `reviewed_by`, `reviewed_at` | instructor submission workflow (FR-INS-10, FR-ADM-08) |

Lesson `content` jsonb by type:
- `text`: `{ "markdown": "..." }`
- `file`: `{ "file_id": "..." }`
- `live_link`: `{ "session_id": "..." }` (module 09)
- `external_link`: `{ "url": "...", "label": "..." }`
- `video`: uses the `video_asset_id` column
- `quiz`: uses the `quiz_id` column

## API (staff)

Permission: `course.manage`, or `course.manage_own` for courses where the user is a listed instructor.

| Method & path | Purpose |
|---|---|
| `GET /api/studio/courses` | list with status, filters |
| `POST /api/studio/courses` | create draft (title → slug) |
| `GET/PATCH /api/studio/courses/{id}` | details, pricing, SEO, FAQs, outcomes |
| `POST /api/studio/courses/{id}/sections` · `PATCH/DELETE /api/studio/sections/{id}` | sections |
| `POST /api/studio/sections/{id}/lessons` · `PATCH/DELETE /api/studio/lessons/{id}` | lessons |
| `PUT /api/studio/courses/{id}/curriculum-order` | `{sections: [{id, lesson_ids: [...]}]}`: whole order in one call after a drag |
| `POST /api/studio/videos/uploads` | creates a Mux direct upload → `{video_asset_id, upload_url}` |
| `GET /api/studio/videos/{id}` | status polling |
| `POST /api/studio/files/presign` | `{filename, content_type, size, purpose}` → `{file_id, upload_url, fields}` |
| `POST /api/studio/files/{id}/complete` | marks uploaded, queues malware scan |
| `POST /api/studio/courses/{id}/submit` | instructor → review queue |
| `POST /api/studio/courses/{id}/publish` · `/unpublish` · `/archive` | `course.manage` only |
| `GET /api/studio/courses/{id}/preview-token` | lets staff open the learner view without enrolment |
| Same CRUD for `/api/studio/bundles` | items, order, pricing |
| `POST /api/webhooks/mux` | Mux events (signature verified, CSRF-exempt) |

## Backend steps

1. **Mux client** (`core/mux.py`): call the Mux REST API with `httpx` using Basic auth (token ID and secret). Functions:
   - `create_direct_upload(cors_origin)` sends `POST /video/v1/uploads` with `new_asset_settings: {playback_policy: ["signed"], video_quality: "basic"}` (use `plus` if quality needs it) and returns the upload ID and URL.
   - `get_asset(asset_id)`, `delete_asset(asset_id)`.
2. **Upload flow:**
   1. The studio requests an upload. The API creates a `video_assets` row (`waiting_upload`) and the Mux upload, and stores `mux_upload_id`.
   2. The browser PUTs the file directly to `upload_url` (UpChunk or `@mux/mux-uploader-react`, which handles chunking and resume). Video never passes through our API.
   3. The Mux webhook `video.upload.asset_created` sets `mux_asset_id` and `processing`.
   4. `video.asset.ready` sets `mux_playback_id` (the signed one), `duration_s`, `max_resolution` and `ready`, and updates lesson `duration_s` and the course's cached totals.
   5. `video.asset.errored` sets `errored` with the message.
3. **Mux webhook endpoint:** verify the `Mux-Signature` header (HMAC-SHA256 of `timestamp.body` with `MUX_WEBHOOK_SECRET`, reject timestamps older than 5 min). Store the event ID in `webhook_events` (shared table, module 07) for dedupe, then process.
4. **Signed playback** (`core/mux.py: playback_token(playback_id, kind="v", ttl=6h)`): an RS256 JWT signed with the Mux signing key. Claims: `sub=playback_id`, `aud=kind` (`v` video, `t` thumbnail, `s` storyboard), `exp`, `kid=MUX_SIGNING_KEY_ID`. Module 06 issues these only after an access check. Promo videos and preview lessons use the same mechanism, with no enrolment check.
5. **S3 uploads** (MinIO locally through `S3_ENDPOINT_URL`, real S3 on staging and production; code must not branch on environment beyond the client's endpoint setting): presigned POST with conditions on content type and max size:
   - images: jpeg, png or webp up to 5 MB
   - resources: pdf, docx, xlsx, pptx, csv, zip, sav, spv, R, txt up to 100 MB (FR-SUP-01 file types)
   Keys look like `uploads/{purpose}/{yyyy}/{mm}/{uuid}/{safe_filename}`. The bucket is private. Thumbnails are served via CloudFront through a public `/media/public/*` path with copies made on approval. Resources are served only via signed URLs from module 06.
6. **Malware scan** (SEC-09): the `scan_file` Celery task downloads the object and scans it with ClamAV (`clamd` container on the worker host), then sets `scan_status`. Files stay unavailable to learners until `clean`. On `infected`, delete the object and alert admins.
7. **Curriculum ordering:** `PUT curriculum-order` validates that every section and lesson belongs to the course, then rewrites `sort_order` in one transaction.
8. **Publish rules:** to publish, a course needs a title, slug, price (or 0), thumbnail, at least one section with one lesson, and every video lesson `ready`. Otherwise return 422 with a list of problems. Publishing sets `published_at` and calls `trigger_site_rebuild` (module 04).
9. **Instructor permissions:** `course.manage_own` users can edit drafts of their own courses and submit them. Only `course.manage` can publish (FR-INS-10). Every publish and unpublish writes an audit log.
10. **Course versioning** (FR-CRS-20): edits to a published course apply immediately to enrolled learners. Deleting a lesson that has learner progress does a soft delete (`archived_at`) so progress history stays valid.

## Frontend steps (`/admin/courses`, reused for instructors at `/teach/courses` later)

1. **Course list:** table with status badges, search, a "New course" button.
2. **Course editor** with tabs:
   - **Details:** title, slug (auto, editable), subtitle, description (markdown editor with preview), type, level, stage, category, tools, outcomes, audience, prerequisites (repeatable fields), FAQs (repeatable Q/A), instructors (user picker).
   - **Curriculum:** sections and lessons as a nested sortable list using `@dnd-kit/sortable`. Lessons drag within and between sections. Save the order on drop with optimistic UI and roll back on error. Each lesson row shows its type icon, title, duration, a preview toggle and a status (video processing/ready).
   - **Lesson drawer:** opens on click, with a form per type:
     - video: `MuxUploader` with progress, then a processing state, then a ready state with a thumbnail and play button
     - text: markdown editor
     - file: upload to S3 with progress and scan status
     - quiz: picker or "Create quiz" (module 08)
     - live: session picker (module 09)
     - plus a resources list (multiple file uploads) for every type
   - **Pricing and access:** price (₹, stored in paise), compare-at price, sale end, GST rate (default 18%), access validity (lifetime / N days).
   - **Media and SEO:** thumbnail upload with 16:9 crop guide, promo video upload, SEO title and description with character counters.
   - **Publish panel:** shows the checklist from backend step 8, with buttons Submit for review / Publish / Unpublish / Archive, and "Preview as learner".
3. **Bundle editor:** details, course picker with ordering, learning-path toggle, pricing showing live "total value" and "savings".
4. Upload concurrency: allow 3 parallel video uploads. Warn before leaving the page while an upload is in progress.

## Tests

- The Mux webhook rejects bad signatures and stale timestamps; duplicate events are ignored.
- `asset.ready` updates lesson duration and course totals.
- Playback token has the correct `sub`, `aud`, `kid` and expiry (decode with the public key in tests).
- Presign rejects disallowed content types and oversize files.
- Publish fails with a clear problem list when a video is still processing.
- An instructor can't publish; a content manager can.
- Curriculum reorder rejects lessons from another course.

## Done when
- [ ] On staging, an admin creates a course, uploads a 1 GB video directly to Mux, and it becomes ready and playable with a signed token
- [ ] Drag-and-drop reorder persists across reloads
- [ ] File resources upload, get scanned, and show as clean
- [ ] Publishing triggers a site rebuild and the course appears in the catalogue

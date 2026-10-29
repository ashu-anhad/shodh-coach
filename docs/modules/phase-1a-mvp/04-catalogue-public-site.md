# 04 · Catalogue and public site

**Day:** 3
**Goal:** the public, SEO-ready website: home, catalogue with filters and search, course and bundle pages, pricing, legal and contact pages, lead capture, and build-time pre-rendering with automatic rebuilds when content changes.
**BRD:** FR-WEB-01 to -07, -10, -11, -12, -13, -17; FR-CAT-01 to -06; FR-BUN-01 to -04; FR-REV-06 (testimonials); NFR-01, NFR-20; LEG-05, LEG-07

## Scope

| In | Deferred |
|---|---|
| Course, section, lesson and bundle data model; public catalogue API; filters, sort and search; home, catalogue, course, bundle, pricing, roadmap (module 03), about, contact, legal pages; newsletter and enquiry forms; cookie consent with GA4; sitemap and robots; JSON-LD; rebuild on publish | Blog (P2), gated resources (P2), wishlist (P2), course comparison (P2), reviews collection (post-launch: show admin testimonials only), Meilisearch (P2) |

## Data model

| Table | Key columns | Notes |
|---|---|---|
| `categories` | `id`, `slug`, `name`, `sort_order` | e.g. Research methods, Data analysis, Writing |
| `courses` | `id`, `slug` (unique), `title`, `subtitle`, `description` (markdown), `outcomes` (jsonb), `audience` (jsonb), `prerequisites` (jsonb), `faqs` (jsonb list of `{q, a}`), `type` (`self_paced` / `cohort` / `workshop` / `hybrid`), `level` (`beginner` / `intermediate` / `advanced`), `language` (default `en`), `stage_id`, `category_id`, `tools` (text[]), `thumbnail_key`, `promo_playback_id`, `price_paise`, `compare_at_price_paise`, `sale_ends_at`, `gst_rate_bp` (default 1800), `access_days` (null = lifetime), `status` (`draft` / `published` / `unlisted` / `archived`), `published_at`, `total_duration_s` (cached), `lesson_count` (cached), `seo_title`, `seo_description`, `search_vector` (tsvector, generated) | GIN index on `search_vector`; trigram index on `title` |
| `course_instructors` | `course_id`, `user_id`, `sort_order` | |
| `instructor_profiles` | `user_id` (PK), `headline`, `bio`, `photo_key`, `credentials` | public instructor card |
| `sections` | `id`, `course_id`, `title`, `sort_order` | |
| `lessons` | `id`, `section_id`, `course_id` (denormalised), `title`, `type` (`video` / `text` / `file` / `quiz` / `live_link` / `external_link`), `sort_order`, `duration_s`, `is_preview`, `content` (jsonb per type), `video_asset_id` (FK, module 05), `quiz_id` (FK, module 08) | |
| `bundles` | `id`, `slug`, `title`, `subtitle`, `description`, `type` (`stage` / `tool` / `journey`), `stage_id`, `thumbnail_key`, `price_paise`, `compare_at_price_paise`, `gst_rate_bp`, `access_days`, `is_learning_path` (bool), `status`, `seo_title`, `seo_description` | |
| `bundle_items` | `bundle_id`, `course_id`, `sort_order` | order matters for learning paths (FR-BUN-04) |
| `testimonials` | `id`, `name`, `role_line`, `quote`, `photo_key`, `video_playback_id`, `consent_recorded_at`, `is_featured`, `sort_order` | FR-REV-06; consent required to publish |
| `leads` | `id`, `type` (`newsletter` / `contact` / `institutional` / `webinar`), `name`, `email`, `mobile`, `institution`, `message`, `source_path`, `utm` (jsonb), `consent_marketing`, `created_at` | |

`search_vector` is a generated column: weighted `setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', coalesce(subtitle,'')), 'B') || setweight(to_tsvector('english', coalesce(description,'')), 'C')`.

## API (public)

| Method & path | Purpose |
|---|---|
| `GET /api/catalogue/courses` | filters: `stage`, `category`, `tool`, `level`, `type`, `price=free/paid`, `q`; sort: `popular` / `newest` / `price_asc` / `price_desc`; paginated course cards |
| `GET /api/catalogue/courses/{slug}` | full course page: details, instructors, curriculum (titles, durations, preview flags; never content of locked lessons), included bundles, related courses |
| `GET /api/catalogue/bundles` | bundle cards |
| `GET /api/catalogue/bundles/{slug}` | bundle page: items, total value, price, savings |
| `GET /api/catalogue/search?q=` | courses + bundles, top 10 each, for the header search box |
| `GET /api/catalogue/facets` | stages, categories, tools with counts, for filter UI |
| `GET /api/site/home` | featured courses and bundles, upcoming free sessions (module 09), featured testimonials, instructors |
| `GET /api/site/prerender-paths` | all published course and bundle slugs (used at build time) |
| `POST /api/leads` | rate-limited (5 per hour per IP), honeypot field, captures UTM from body |

**Course card shape:** `slug`, `title`, `thumbnail_url`, `instructors[]`, `level`, `type`, `duration_s`, `lesson_count`, `price_paise`, `compare_at_price_paise`, `sale_ends_at`, `badges[]` (`new` if published in the last 30 days, `live` if type is cohort, workshop or hybrid).

## Backend steps

1. Create models and migrations, including the generated `search_vector` column and indexes.
2. **Catalogue service:**
   - Public queries only return `status = published`. `unlisted` is reachable by slug only.
   - **Search:** if `q` is set, use `search_vector @@ websearch_to_tsquery('english', q)` ranked by `ts_rank`, unioned with `similarity(title, q) > 0.3` for typo tolerance (FR-CAT-03).
   - **Popular sort:** by active enrolment count (a cached counter column `enrolment_count` updated by module 06).
   - **Effective price:** if `compare_at_price_paise` is set and `sale_ends_at` is null or in the future, show the strike-through. One helper `effective_price(product, now)` is shared with module 07 so the displayed price always equals the charged price.
3. **Bundle value:** `total_value = sum(course.price_paise)`, `savings = total_value - bundle.price_paise`.
4. **Curriculum in public responses:** lesson `content` is never included. Preview lessons get `is_preview: true`, and module 06 serves their content without enrolment.
5. Cache course pages and the home payload in Redis for 5 min. Clear them on course or bundle change.
6. **Rebuild trigger:** when a course or bundle is published, unpublished or edited while published, enqueue `trigger_site_rebuild`. That task debounces with a Redis lock (`rebuild:pending`, 5 min) and then calls GitHub `repository_dispatch` with event `content-changed`. The deploy workflow listens for it and rebuilds the web app.
7. **Leads:** store the lead and, for `institutional`, email the founders (module 10). Drop the request silently if the honeypot is filled.

## Frontend steps

1. **Pre-rendering** (`react-router.config.ts`):
   ```ts
   prerender: async () => {
     const res = await fetch(`${process.env.BUILD_API_URL}/api/site/prerender-paths`).then(r => r.json());
     return ["/", "/courses", "/roadmap", "/pricing", "/about", "/contact",
             ...LEGAL_PAGES.map(p => `/legal/${p}`),
             ...res.courses.map(s => `/courses/${s}`),
             ...res.bundles.map(s => `/bundles/${s}`)];
   }
   ```
   Public route modules use `loader` (runs at build time for pre-rendered paths) to fetch their data, so the HTML ships with content. Filters and search on `/courses` then run client-side with TanStack Query.
2. **Home (`/`):** hero with the value proposition and two CTAs (Explore the roadmap, Browse courses); a compact roadmap strip of stages 0–7; featured bundles; featured courses; upcoming free webinars; why One Academy (differentiators D-01 to D-04); testimonials; instructor highlight; academic integrity promise (ETH-01); final CTA.
3. **Catalogue (`/courses`):** filter sidebar (a drawer on mobile) for stage, category, tool, level, format and price; sort dropdown; search input with debounce; card grid; pagination; and an empty state with a "clear filters" action. Filters sync to the URL query string.
4. **Course page (`/courses/:slug`):** in the order FR-CAT-05 lists: title, subtitle, promo video (Mux player, public playback), what you'll learn, who it's for, prerequisites, curriculum accordion (preview lessons playable in a modal), format and schedule, instructors, what's included, access validity, testimonials, FAQs, and related courses. A sticky price box (bottom bar on mobile) has **Buy now**, **Add to cart**, and "Included in <bundle>" links.
5. **Bundle page (`/bundles/:slug`):** included courses in order, total value vs price, savings, and the same sticky price box. Learning paths show "Complete in order" and a path certificate note.
6. **Pricing (`/pricing`):** compare individual courses, bundles and (later) memberships. For MVP: a bundle comparison table plus a "pay per course" explainer.
7. **About, Contact, Legal:** legal pages are markdown files in `web/app/content/legal/` (terms, privacy, refund, academic-integrity, cookies), rendered at build time. Contact page has a general form and an "Institutional enquiry" form (FR-WEB-11). Show seller details and the grievance officer (LEG-05).
8. **Newsletter form** in the footer → `POST /api/leads` with type `newsletter` and an explicit marketing consent checkbox.
9. **SEO:**
   - `meta` on every public route via `buildMeta`.
   - JSON-LD: `Organization` on home, `Course` (with `provider`, `offers` price in INR) on course pages, `FAQPage` where FAQs exist.
   - Build step writes `sitemap.xml` from the pre-render list, and `robots.txt` (staging returns `Disallow: /`).
10. **Cookie consent and analytics:** a banner with Accept / Reject / Manage. Load GA4 (and any pixels) only after consent, and store the choice in `localStorage` (FR-WEB-13, LEG-07).
11. **WhatsApp button:** fixed bottom-right with safe offset above the mobile bottom bar. Links to `https://wa.me/<number>?text=<prefilled>` (FR-WEB-17).
12. **UTM capture:** on first visit, save UTM params in `localStorage`, then attach them to leads and signups.

## Tests

- Catalogue excludes drafts, filters combine correctly, and sort orders work.
- A search for "regresion" finds "Regression" via trigram similarity.
- The course detail response never includes locked lesson content.
- `effective_price` respects `sale_ends_at`.
- The rebuild trigger fires once for several edits within 5 minutes.
- Leads: honeypot drops the request; rate limit applies.
- The web build pre-renders course pages containing the course title in the HTML.

## Done when
- [ ] All public pages exist and are pre-rendered; view-source shows the content
- [ ] Filters, sort and search work on `/courses`, with state in the URL
- [ ] Publishing a course triggers a rebuild, and the new page is live within about 10 minutes
- [ ] Lighthouse on the course page: performance ≥ 90 on mobile, SEO 100, LCP < 2.5 s
- [ ] GA4 loads only after cookie consent

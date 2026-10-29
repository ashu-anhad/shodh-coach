# 24 · Growth and marketing

**Phase:** P2 (month 4–8), with reviews and ratings early because they help conversion. Some items are P3.
**Goal:** tools that bring in and convert learners: reviews and ratings, blog, lead magnets and free tools, self-assessment quiz, landing pages, referrals, affiliates, abandoned-cart recovery, early-bird and group pricing, campaigns and drip sequences, wishlist, recommendations and course comparison.
**BRD:** FR-REV-01 to -07; FR-WEB-08, -09, -14, -16; FR-RES-01 to -07; FR-PRO-03 to -07; FR-PAY-09, -10; FR-NOT-06, -07; FR-CAT-07 to -10; FR-BUN-05, -06; R-01

Each feature below is independent; build in the order of the table.

| # | Feature | Phase | Effort |
|---|---|---|---|
| 1 | Reviews and ratings | P1 deferred | S |
| 2 | Resource library and free tools | P1/P2 | M |
| 3 | Blog | P2 | M |
| 4 | Self-assessment quiz (lead magnet) | P2 | S |
| 5 | Abandoned-cart reminders | P2 | S |
| 6 | Referral programme | P2 | M |
| 7 | Campaigns and drip sequences | P2 | M |
| 8 | Affiliate programme | P2 | L |
| 9 | Pricing extras: early-bird, group discount, upgrade pricing, build-your-own bundle, gifting | P2 | M |
| 10 | Wishlist, notify-me, recommendations, comparison | P2 | M |
| 11 | Landing page builder | P2 | M |
| 12 | Scholarships / fee waivers | P3 | S |

## 1. Reviews and ratings (FR-REV-01 to -07)

- **Data:** `course_reviews_public` (`course_id`, `user_id` unique pair, `rating` 1–5, `body`, `status` visible/hidden/pending, `instructor_reply`, `replied_at`); `courses.rating_avg`, `rating_count`, `rating_dist` (jsonb) cached.
- **Rules:** only enrolled learners with progress ≥ `REVIEW_MIN_PROGRESS` (20%) (BR-12); one review per learner per course, editable; reports → moderation; instructor public reply (module 22).
- **Prompts:** at 100% completion and on certificate issue (FR-REV-07).
- **UI:** rating summary and distribution bars on course pages, review list with sort, review dialog in the player; JSON-LD `aggregateRating` added to the Course schema.

## 2. Resource library and research toolkit (FR-RES-01 to -07, FR-WEB-09)

- **Data:** `resources` (`slug`, `title`, `type` template/checklist/guide/dataset/syntax, `stage_id`, `discipline`, `file_id`, `access` free/registered/member/course, `course_id`, `download_count`), `resource_downloads`.
- **Gated lead magnets:** free resources behind an email form for visitors (creates a lead with consent, emails the file link), instant download for logged-in users.
- **Tools (client-side, no backend):** sample size calculator (Cochran / Yamane with finite population correction), "which statistical test" decision tree, Cronbach's alpha interpreter, citation style quick guide (FR-RES-04).
- **Journal guidance pages** (FR-RES-05): content pages linking to official indexing lists (UGC-CARE, Scopus, Web of Science) and a predatory-journal checklist. Link out; don't copy lists.
- **Glossary** (FR-RES-06) as pre-rendered pages for SEO.
- Pages pre-rendered via module 04.

## 3. Blog (FR-WEB-08)

- **Data:** `blog_posts` (`slug`, `title`, `excerpt`, `body` markdown, `cover_key`, `author_id`, `category_id`, `tags`, `status`, `published_at`, `seo_*`), `blog_categories`.
- **Admin editor** with markdown, preview, scheduled publish (beat task), SEO fields.
- **Public:** `/blog`, `/blog/:slug`, category and tag pages, search, share buttons, related posts, inline CTAs to courses. JSON-LD `Article`. Pre-rendered; publishing triggers the module 04 rebuild. Consider switching public routes to server rendering here if the post count grows large (see plan "Pre-render or server-render").

## 4. Self-assessment quiz (FR-WEB-16)

- "Which PhD stage are you in?" and "Research readiness quiz": reuse module 08 quiz engine with scoring bands mapped to stages and recommended courses. Visitors enter email to see detailed results (lead with consent); results page recommends a bundle.

## 5. Abandoned-cart reminders (FR-PAY-09)

- Persist the cart server-side for logged-in users (`carts`, `cart_items`; client cart syncs on login).
- Beat task hourly: carts or pending orders untouched for `ABANDON_DELAY` (default 2 h) with no paid order since → one email (and WhatsApp if opted in, marketing consent required) with a resume link; a second reminder after 24 h with an optional time-limited coupon; stop after purchase or opt-out.

## 6. Referral programme (FR-PRO-03)

- **Data:** `referral_codes` (`user_id`, `code`), `referrals` (`referrer_id`, `referee_id`, `status` pending/qualified/rewarded/void, `order_id`).
- Link `/?ref=CODE` → cookie for 30 days → stored on signup.
- Qualification: referee's first paid order, not refunded within the refund window (reward after the hold).
- Rewards: referee gets X% off the first order (auto coupon); referrer gets wallet credit (module 14) on qualification.
- Abuse checks: no self-referral (same email, mobile, payment fingerprint), cap per month.
- UI: referral page in account with link, share buttons, stats.

## 7. Campaigns and drip sequences (FR-NOT-06, -07)

- **Segments:** saved filters (stage, discipline, course owned/not owned, membership status, inactivity days, institution, lead type) evaluated at send time.
- **Broadcasts:** compose (email or approved WhatsApp template), choose segment, preview count, schedule; send in batches through module 18 with marketing consent enforced; unsubscribe link; per-campaign stats (sent, delivered, opened via SES events, clicked via redirect tracking, converted via UTM).
- **Drip sequences:** trigger (lead created of type webinar, signup without purchase, course completed) → steps with delays → exit on purchase or unsubscribe. `sequence_enrolments` table tracks position; beat task every 15 min advances them.

## 8. Affiliate programme (FR-PRO-04)

- **Data:** `affiliates` (user or external partner, `code`, `commission_bp`, `cookie_days`, `status`, payout profile shared with module 22), `affiliate_clicks`, `affiliate_conversions` (`order_id`, `amount`, `commission_paise`, `status` pending/approved/paid/void).
- Last-click attribution within the cookie window; commission on net revenue; approved after the refund hold; refunds void; monthly payouts with TDS via module 22's payout machinery (LEG-04).
- Affiliate dashboard: clicks, signups, conversions, earnings, links and creatives. Disclosure requirement in the affiliate terms (ethical, disclosed partnerships).

## 9. Pricing extras

- **Early-bird (FR-PRO-05):** price tiers by date on cohort products (`price_schedule` jsonb), shown with countdown; `effective_price` handles it.
- **Group discount (FR-PRO-06):** "3+ scholars from the same department": a group checkout where one buyer pays for N seats and invites others (reuses module 23 seat mechanics for a small group) or a coupon issued after verification.
- **Upgrade pricing (FR-BUN-05):** bundle price minus the value of courses already owned (floored at a minimum), shown as "Complete the bundle for ₹X".
- **Build your own bundle (FR-BUN-06):** pick any N from an eligible list at a fixed price; implemented as a bundle with `type = byo` and validation at quote time.
- **Gifting (FR-PAY-10):** buyer enters the recipient's email; on payment, the recipient receives a claim link that grants the enrolment to their account; invoice to the buyer.

## 10. Discovery features

- **Wishlist (FR-CAT-07):** `wishlist_items`; heart button on cards; price-drop email (marketing consent).
- **Notify me (FR-CAT-10):** for upcoming courses and next cohorts; email when published or enrolment opens.
- **Recommendations (FR-CAT-08):** rules first: same stage next course, frequently bought together (co-purchase counts from orders), popular in discipline. AI-based recommendations later in module 25.
- **Comparison (FR-CAT-09):** compare up to 3 courses side by side (client-side from catalogue data).

## 11. Landing page builder (FR-WEB-14)

- Block-based pages stored as JSON (`landing_pages`: slug, blocks, seo, status): hero, course grid, bundle highlight, testimonial strip, FAQ, countdown, lead form, rich text. Rendered by a fixed set of React components; pre-rendered at build; UTM-aware lead forms.

## 12. Scholarships (FR-PRO-07, P3)

- Application form (need statement, institution, documents), admin review, approval issues a 100% or partial coupon locked to the applicant and product.

## Cross-cutting

- All marketing messages require marketing consent and include unsubscribe (FR-NOT-05, LEG-05); claims reviewed for accuracy (ETH-07).
- Every acquisition feature writes UTM and source to PostHog and orders for module 20 funnels.

## Tests (per feature, key ones)

- Review eligibility at the progress boundary; one per learner; aggregate updates.
- Gated resource creates a lead with consent and never exposes the file URL without the form.
- Abandoned cart stops after purchase; respects marketing consent.
- Referral: no self-referral; reward only after the hold; void on refund.
- Affiliate attribution last-click within window; commission void on refund.
- Upgrade pricing never goes below the configured floor.
- Gift claim grants exactly one enrolment to the claiming account.

## Done when
- Each feature ships with its own checklist in the PR description, based on the bullets above.

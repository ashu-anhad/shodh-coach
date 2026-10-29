# 01 · Frontend shell

**Days:** 1–3, then extended by every module
**Goal:** the React app's structure, layouts, auth-aware routing, data fetching and design system, so feature modules only add pages and components.
**BRD:** FR-MOB-01 (usable at 360px), NFR-10 (WCAG 2.1 AA), NFR-11 (simple UI), NFR-12 (consistent design system), NFR-14, NFR-15 (i18n-ready), NFR-20 (pre-rendered public pages)

## Scope

| In | Deferred |
|---|---|
| Layouts, routing, auth guard, API client wrapper, design tokens, core UI components, toasts, error pages, SEO meta helper, i18n setup (English only) | Dark mode (P2), PWA (P2), Hindi strings (Q-12) |

## Route map

Route modules live in `web/app/routes/` and are registered in `app/routes.ts`.

| Area | Layout | Routes | Rendering |
|---|---|---|---|
| Public | `PublicLayout` (header, footer, WhatsApp button, cookie banner) | `/`, `/roadmap`, `/courses`, `/courses/:slug`, `/bundles/:slug`, `/pricing`, `/live`, `/live/:slug`, `/about`, `/contact`, `/legal/:page`, `/verify/:certificateNo`, `/cart` | Pre-rendered except `/live/:slug`, `/verify/*`, `/cart` |
| Auth | `AuthLayout` (centred card) | `/login`, `/signup`, `/verify-email`, `/forgot-password`, `/reset-password` | Client |
| Learner | `AppLayout` (top bar, side nav on desktop, bottom nav on mobile) | `/onboarding`, `/dashboard`, `/learn/:courseSlug/:lessonId?`, `/my-roadmap`, `/sessions`, `/orders`, `/orders/:orderNo`, `/certificates`, `/account`, `/checkout`, `/checkout/:orderNo/status` | Client, requires login |
| Admin | `AdminLayout` (side nav filtered by permission) | `/admin/*` (module 11) | Client, requires staff permission |

## Steps

### 1. Design tokens and base styles
1. Define colours, radius, spacing and type scale as CSS variables in `app/styles/tokens.css` and map them into the Tailwind theme. Use one accent colour, a neutral scale, and semantic `success` / `warning` / `danger`.
2. Fonts: one display face for headings, one body face, loaded with `font-display: swap` and system fallbacks.
3. Base styles: visible focus ring (`:focus-visible`), `prefers-reduced-motion` respected, minimum tap target 44px.
4. Confirm colour contrast meets AA (4.5:1 for text) for every token pair.

### 2. Core components (`app/components/ui/`)
Build these once, accessible by default:

| Component | Notes |
|---|---|
| `Button` | variants: primary, secondary, ghost, danger; sizes; `loading` state; renders as `<a>` when given `to` |
| `Input`, `Textarea`, `Select`, `Checkbox`, `RadioGroup`, `Switch` | label always linked; error text with `aria-describedby` |
| `FormField` | wraps react-hook-form `Controller` + zod error message |
| `Card`, `Badge`, `Pill` | |
| `Modal` / `Drawer` | focus trap, Esc to close, returns focus |
| `Tabs`, `Accordion` | keyboard arrow navigation |
| `Table` | responsive: stacks into cards below 640px |
| `Pagination`, `EmptyState`, `Skeleton`, `Spinner` | |
| `Toast` | global provider; `toast.success("Saved")`, `toast.error(message)` |
| `Price` | formats paise as `₹1,499` (Indian grouping, `en-IN`), with strike-through original price |
| `DateTime` | formats in user's time zone, default IST |

### 3. Data fetching
1. `app/lib/api/client.ts` (from module 00) is the only way to call the API.
2. `app/lib/query.ts` creates the `QueryClient` with `staleTime: 30s` and `retry: 1`. 401 errors are never retried.
3. Per feature, put query hooks in `features/<module>/queries.ts`, e.g. `useCourse(slug)`, `useMyLearning()`. Use query keys like `["course", slug]`.
4. A global error handler maps API errors to toasts. A 401 on a protected route redirects to `/login?next=<path>`.

### 4. Auth state and guards
1. `useMe()` query calls `GET /api/auth/me`. It returns the user with roles and permissions, or `null`.
2. `AppLayout`'s `clientLoader` fetches `me`. If there's no user, redirect to `/login?next=...`. If the user hasn't finished onboarding, redirect to `/onboarding` (module 03).
3. `AdminLayout`'s `clientLoader` also requires at least one `admin.*` permission. Otherwise show a 403 page.
4. `<Can permission="course.manage">` hides UI the user can't use. The server still enforces every permission (SEC-03).
5. Logout calls `POST /api/auth/logout`, clears the query cache, and navigates to `/`.

### 5. Layouts
1. `PublicLayout`: logo, nav (Roadmap, Courses, Live, Pricing), login/sign-up or avatar menu, cart icon with count, footer with legal links, grievance officer contact (LEG-01), and the WhatsApp chat button (FR-WEB-17).
2. `AppLayout`: nav items Dashboard, My Learning, Roadmap, Live sessions, Orders, Certificates, Account. Below 768px, use a bottom tab bar with the top 4 items.
3. `AdminLayout`: side nav built from a config array, each item tagged with a required permission.

### 6. SEO helper
1. `app/lib/seo.ts` exports `buildMeta({ title, description, path, image, jsonLd })`, which returns React Router `meta` entries: title, description, canonical URL, Open Graph and Twitter tags.
2. Each public route exports `meta` using it. Module 04 adds JSON-LD for Course, Organization and FAQ.

### 7. Error and status pages
- `ErrorBoundary` at root: friendly 500 page with a "Try again" button; reports to Sentry (`@sentry/react`).
- 404 page with links to Courses and Roadmap.
- 403 page for admin routes.

### 8. i18n readiness
1. Add `react-i18next` with one `en` namespace per area.
2. New UI strings go through `t()`. Number and date formatting uses `en-IN` via `Intl` (NFR-15).

### 9. Cart state
- The cart lives in `localStorage` (`oa_cart`: list of `{type, id}`), with safe read/write wrapped in try/catch. It's exposed through `useCart()`.
- The server recalculates all prices at order creation (module 07). The client never sends prices.

## Tests
- Component tests for `Button`, `FormField` errors, `Modal` focus trap, `Price` formatting (`149900` → `₹1,499`).
- Guard test: an unauthenticated visit to `/dashboard` redirects to `/login?next=/dashboard`.
- axe accessibility check on the layout shells (vitest + `jest-axe`).

## Done when
- [ ] All four layouts render with placeholder pages at 360px and 1440px
- [ ] Login redirect and admin 403 work against the real `/api/auth/me`
- [ ] Toasts, error boundary and 404 page work
- [ ] Lighthouse accessibility score ≥ 95 on the home placeholder

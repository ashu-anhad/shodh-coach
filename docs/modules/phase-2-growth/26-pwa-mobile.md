# 26 · PWA and mobile apps

**Phase:** PWA in P2 (month 5–6); native Android then iOS in P3 (month 11+).
**Goal:** make the web app installable with push notifications and an offline shell, then ship native apps with offline encrypted video downloads and live-session joining.
**BRD:** FR-MOB-02 (P2), FR-MOB-03 (P3), FR-NOT-01 (browser push, P2), FR-CRS-18 (offline downloads in app), persona "Priya" (learns on mobile)

## Part A: Progressive Web App (P2)

### Scope

| In | Deferred |
|---|---|
| Web app manifest, install prompt, app icons and splash, service worker with offline shell and cached static assets, offline page, web push notifications (Android/desktop; iOS for home-screen apps), update-available prompt | Offline video (not possible securely in a browser; native apps only), background sync of progress (stretch) |

### Platform note
React Router v7 with Vite can use `vite-plugin-pwa` (Workbox) to generate the service worker.

### Steps
1. **Manifest** (`/manifest.webmanifest`): name, short name, start URL `/dashboard?source=pwa`, display `standalone`, theme and background colours from tokens, icons 192/512 and maskable variants.
2. **Service worker** (Workbox via `vite-plugin-pwa`):
   - Precache hashed JS/CSS and the app shell.
   - Runtime caching: pre-rendered public HTML stale-while-revalidate; images cache-first with expiry; **never cache `/api/*` responses that are user-specific**, and never cache video.
   - Offline fallback page with "You're offline. Your downloads are available in the app." (once native exists) and retry.
   - `skipWaiting` only after the user clicks "Update available, reload" to avoid breaking open sessions.
3. **Install prompt:** capture `beforeinstallprompt`; show a subtle "Install app" button on the dashboard after the second visit; iOS shows instructions ("Share → Add to Home Screen").
4. **Web push** (FR-NOT-01):
   - VAPID keys in Secrets Manager; `push_subscriptions` table (`user_id`, `endpoint`, `p256dh`, `auth`, `user_agent`, `created_at`, `last_success_at`).
   - Ask permission only after a meaningful action (e.g. registering for a live session: "Get a reminder 15 minutes before?").
   - `PushAdapter` in module 18 using `pywebpush`; remove subscriptions on 404/410.
   - Notification click opens the relevant page.
5. **Lighthouse PWA checks** and test install on Android Chrome, desktop Chrome/Edge, and iOS Safari home screen.

### Tests
- Service worker never caches `/api/me/*` or lesson payloads (inspect cache storage in a Playwright test).
- Push: subscription stored; expired endpoints removed; preferences respected.
- Update prompt appears after a deploy and reload loads the new version.

### Done when
- [ ] Installable on Android and desktop with correct icons and standalone display
- [ ] Live-session reminders arrive as push notifications for opted-in users
- [ ] Offline shows a friendly page instead of a browser error

## Part B: Native apps (P3)

### Approach decision
Build with **React Native (Expo)**, Android first. Reasons: the team already writes React and TypeScript; the generated API client and much of the business logic (formatting, validation schemas) can be shared from a `packages/shared` workspace; Expo handles builds, OTA updates and push.

### Scope (FR-MOB-03)
Learning (dashboard, player, quizzes), **offline downloads** (encrypted, in-app only), live-session join, doubts, notifications, profile. **Purchasing** is subject to store rules (below).

### Key components

| Need | Approach |
|---|---|
| Auth | same session model via a mobile-specific token flow: `POST /api/auth/mobile/login` returns a long-lived refresh token stored in the OS secure store, and short-lived access tokens; Google sign-in via native SDK; OTP login (module 18) |
| Video streaming | Mux HLS with signed tokens in a native player (`react-native-video`) |
| **Offline downloads (FR-CRS-18)** | needs DRM-protected offline playback: Widevine on Android, FairPlay on iOS. Mux and VdoCipher both offer DRM; VdoCipher has mature offline-download SDKs for mobile. Decide the provider here (ties to Q-08). Downloads expire when access ends and require a periodic online licence check (e.g. every 7 days) |
| Push | Expo push / FCM / APNs through module 18 `MobilePushAdapter`; device tokens table |
| Live sessions | open join link in the Zoom app or browser at reveal time |
| Deep links | `shodhcoach://` and universal/app links for lessons, sessions, doubts |
| Analytics and crashes | PostHog mobile SDK (consent), Sentry React Native |
| OTA updates | Expo updates for JS-only fixes; store releases for native changes |

### Store and payments rules
App stores require their in-app purchase systems for digital goods consumed in the app in many cases, with commissions; rules in India have been changing (user-choice billing and court/regulatory decisions). Before building purchase flows: check current Google Play and Apple policies for education/digital content in India, and choose between (a) no purchasing in-app (consumption only, "reader app" style where allowed), (b) store billing for memberships, or (c) alternative billing where permitted. Prices and access must stay consistent across web and app.

### Steps (outline)
1. Monorepo workspace: `apps/mobile` (Expo), `packages/shared` (API client, types, zod schemas, formatting).
2. Mobile auth endpoints and token rotation with revocation tied to module 02 sessions (counts toward the concurrent-session limit).
3. Screens: login, dashboard, course player, quiz, downloads manager, sessions, doubts, notifications, profile.
4. DRM provider integration and offline download manager (queue, storage limits, Wi-Fi-only option, expiry handling).
5. Push and deep links.
6. Internal testing track → closed beta with Phase 1 learners → Play Store release; then iOS.

### Done when
- [ ] Android app on the Play Store: learners log in, stream and download lessons for offline viewing (DRM-protected), take quizzes, receive push reminders and join live sessions
- [ ] Downloads become unplayable after access ends or after the offline licence window without connectivity

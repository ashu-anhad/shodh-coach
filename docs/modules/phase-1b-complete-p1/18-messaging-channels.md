# 18 · Messaging channels: WhatsApp, SMS OTP and in-app notifications

**Phase:** post-launch (P1 deferred). Start the paperwork during the MVP build; ship in month 2.
**Goal:** add WhatsApp (template messages for reminders and confirmations), SMS (OTP login and critical alerts), an in-app notification centre, per-category preferences, admin-editable templates, and engagement nudges, all through the module 10 notification service.
**BRD:** FR-NOT-01 (all channels), -03, -04, -05, -08; FR-AUTH-03 (mobile OTP login), -08 (preferences by category and channel); FR-LIVE-08 (WhatsApp reminders); FR-PAY-06 (WhatsApp confirmation); FR-SUP-22 (WhatsApp support link); FR-NOT-06/-07 belong to module 24

## Lead-time work (start during MVP weeks)

| Item | Why | Typical time |
|---|---|---|
| WhatsApp Business: pick a BSP (Gupshup, Interakt, AiSensy or Twilio), verify the business in Meta Business Manager, register a display name and number | required to send template messages | 1–2 weeks |
| WhatsApp template approval (one per message type, with variables) | Meta must approve each template | 1–3 days each |
| SMS: DLT registration (entity, sender ID/header, content templates) on an operator portal, then an SMS provider (MSG91 or Twilio) | Indian rules block unregistered commercial SMS | 1–2 weeks |

## Scope

| In | Deferred |
|---|---|
| Channel adapters (WhatsApp via BSP, SMS via MSG91), mobile OTP login and mobile verification, in-app notification centre (bell), preferences by category × channel, admin-editable templates with variables and preview, delivery status callbacks per channel, engagement nudges (inactivity, incomplete course, milestone), quiet hours | Browser push (with PWA, module 26), campaigns and drip sequences (module 24), inbound WhatsApp conversations into tickets (stretch) |

## Data model

| Table | Key columns | Notes |
|---|---|---|
| `notification_templates` | `id`, `key`, `channel` (`email` / `whatsapp` / `sms` / `in_app`), `category`, `subject`, `body`, `variables` (text[]), `provider_template_id` (WhatsApp/DLT ID), `is_active`, `updated_by` | email templates move from code to DB with code files as seed defaults (FR-NOT-04) |
| `notification_preferences` | `user_id`, `category`, `channel`, `enabled` | categories: `account`, `orders`, `learning`, `live_sessions`, `mentoring`, `support`, `community`, `marketing` |
| `in_app_notifications` | `id`, `user_id`, `category`, `title`, `body`, `link`, `read_at`, `created_at` | index (`user_id`, `read_at`) |
| `notification_logs` | add `channel`, `provider`, `delivered_at`, `read_at` | FR-NOT-08 |
| `users` | add `mobile_verified_at`, `whatsapp_opt_in_at` | |
| `otp_codes` | stored in Redis, not DB: `otp:{purpose}:{mobile}` → hash, attempts | TTL 5 min |

## Rules

- **Transactional categories** (`account`, `orders`) can't be disabled for email; WhatsApp and SMS for them follow opt-in.
- **WhatsApp requires explicit opt-in** (checkbox at signup or in account settings) and a verified mobile; store `whatsapp_opt_in_at`.
- **Marketing** on any channel requires marketing consent (module 02) and respects unsubscribe (FR-NOT-05).
- **Quiet hours:** non-urgent WhatsApp/SMS not sent 9 pm–8 am IST; queued until 8 am. Live-session reminders and OTPs are exempt.
- **Channel fallback:** if WhatsApp fails (not on WhatsApp, template error), fall back to email for transactional messages.

## Service changes

`notifications.notify(user, event_key, context)` replaces direct `send_email` calls:
1. Look up active templates for `event_key` across channels.
2. For each channel: check preference, opt-in, quiet hours, suppression.
3. Create the log row and enqueue the channel's delivery task after commit.
4. Always create the in-app notification for events that have one.

Existing calls are migrated by mapping each email template key to an event key.

## Channel adapters

| Adapter | Send | Status callbacks |
|---|---|---|
| `WhatsAppAdapter` (BSP REST API) | template name + language + ordered variables + optional document (invoice PDF URL, ICS) | BSP webhook: sent / delivered / read / failed → log |
| `SmsAdapter` (MSG91) | DLT template ID + variables; OTP via provider OTP API or plain template | delivery report webhook |
| `InAppAdapter` | insert row; publish to Redis channel `inapp:{user_id}` for live badge updates (SSE endpoint) | n/a |
| `EmailAdapter` | module 10 | module 10 |

All webhooks are signature-verified (method per provider) and deduplicated like module 07.

## Mobile OTP login (FR-AUTH-03)

1. `POST /api/auth/otp/request {mobile}`: normalise to E.164 (`+91…`), rate limit (3 per 15 min per mobile, 10 per hour per IP), generate a 6-digit code, store its hash in Redis (5 min TTL, max 5 attempts), send via SMS (and WhatsApp if the user opted in).
2. `POST /api/auth/otp/verify {mobile, code}`: constant-time compare; on success find the user by verified mobile, or create one (then require email + consents on the next screen), create session.
3. Account settings: add/change mobile via OTP verification (FR-AUTH-07).

## WhatsApp template set (submit for approval)

`order_confirmed`, `payment_failed`, `session_registered`, `session_reminder_24h`, `session_reminder_1h`, `session_rescheduled`, `recording_available`, `mentoring_confirmed`, `mentoring_reminder`, `doubt_answered`, `certificate_issued`, `membership_renewal_reminder`, `membership_payment_failed`, `otp` (authentication category).

## Engagement nudges (FR-NOT-03)

Beat task daily at 10 am IST, each nudge sent at most once per user per course per 7 days:

| Nudge | Condition |
|---|---|
| Inactivity | enrolled, no lesson activity for 7 days, course incomplete |
| Incomplete course | progress 50–95%, no activity for 3 days |
| Next lesson | completed a lesson yesterday, didn't start the next |
| Milestone | crossed 25/50/75/100% (sent immediately from the progress service) |
| Expiry | access expires in 7 days (moves here from module 10) |

## Frontend steps

1. **Bell icon** in `AppLayout` with unread count (SSE `GET /api/me/notifications/stream`, fallback polling every 60 s); dropdown with latest 10; `/notifications` full list; mark one / all read.
2. **`/account` → Notifications:** grid of categories × channels with switches; transactional email locked on with an explanation; WhatsApp opt-in with mobile verification; quiet hours note.
3. **Login page:** "Log in with mobile OTP" tab; OTP input with resend timer.
4. **Admin templates editor:** per event and channel; variable chips; preview with sample data; for WhatsApp/SMS show the provider template ID and warn that text must match the approved template exactly.
5. **Admin user 360:** notification log shows channel, status and timestamps.

## Tests

- `notify` respects preferences, opt-ins, quiet hours (freezegun) and marketing consent per channel.
- WhatsApp failure falls back to email for transactional events.
- OTP: hash only, 5 attempts max, expiry, rate limits, constant-time compare, no user enumeration in responses.
- Provider webhooks verified and deduplicated; statuses update logs.
- Nudges sent once per window; not sent to users who opted out of `learning`.
- In-app SSE delivers a new notification to the right user only.

## Done when
- [ ] Live-session reminders arrive on WhatsApp for opted-in users and by email for others
- [ ] A user logs in with mobile OTP
- [ ] The bell shows new notifications live; preferences turn channels off per category
- [ ] Admins edit an email template and preview it without a deploy

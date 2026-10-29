# 10 · Notifications

**Day:** 6 (core), with templates added by each module as needed
**Goal:** one reliable way to send transactional email from anywhere in the code, with templates, retries, a delivery log, and respect for user preferences.
**BRD:** FR-NOT-01 (email at MVP), FR-NOT-02 (transactional set), FR-NOT-05, FR-NOT-08; FR-AUTH-08 (preferences, partial); LEG-01

## Scope

| In | Deferred |
|---|---|
| Email through Amazon SES (Mailpit locally), Jinja2 templates (HTML + text), Celery send task with retries, delivery log, SES bounce and complaint handling, suppression list, marketing opt-in respected | WhatsApp (BSP onboarding and template approval), SMS, in-app notification centre, browser push, admin-editable templates (FR-NOT-04: templates live in code at MVP), campaigns and drip sequences (P2), engagement nudges (post-launch) |

## Data model

| Table | Key columns | Notes |
|---|---|---|
| `notification_logs` | `id`, `user_id` (nullable), `to_email`, `template_key`, `category` (`transactional` / `marketing`), `subject`, `status` (`queued` / `sent` / `delivered` / `bounced` / `complained` / `failed` / `suppressed`), `provider_message_id`, `error`, `context_ref` (e.g. `order:OA-26-000123`), `created_at`, `sent_at` | FR-NOT-08; index on `to_email`, `context_ref` |
| `email_suppressions` | `email` (citext PK), `reason` (`hard_bounce` / `complaint` / `manual`), `created_at` | never send to these |

## Template catalogue (MVP)

| Key | Trigger | Module |
|---|---|---|
| `auth.verify_email` | signup, resend | 02 |
| `auth.password_reset` | forgot password | 02 |
| `auth.email_change` | change email | 02 |
| `auth.password_changed` | password changed or reset (security notice) | 02 |
| `order.confirmation` | order paid, with invoice PDF link and "Start learning" | 07 |
| `order.payment_failed` | payment failed, with a retry link while the order is valid | 07 |
| `enrolment.granted_by_admin` | manual enrolment | 11 |
| `enrolment.expiring` | 7 days before access expiry (beat task, daily) | 06 |
| `certificate.issued` | certificate ready | 08 |
| `session.registered` | registration (ICS attached) | 09 |
| `session.reminder_24h`, `session.reminder_1h` | beat task | 09 |
| `session.rescheduled`, `session.cancelled` | staff action | 09 |
| `session.recording_available` | recording attached | 09 |
| `lead.institutional_enquiry` | to founders, internal | 04 |
| `admin.alert` | internal: payment mismatch, infected file, failed reconciliation | 05, 07 |

## Backend steps

1. **Templates:** `api/app/templates/email/` holds `base.html` (brand header, footer with legal name, address, support email and grievance contact) plus `<key>.html` and `<key>.txt` per template. Subjects live in a `SUBJECTS` dict keyed by template, rendered with the same context. Keep the HTML simple, table-based and inline-styled for email clients. Write a `premailer` step (or hand-inline the styles) so CSS survives.
2. **`notifications.send_email(template_key, to, context, user_id=None, category="transactional", attachments=None, context_ref=None)`:**
   - Skip if the address is in `email_suppressions` (log `suppressed`).
   - Skip marketing emails unless the user's latest `marketing` consent is granted (FR-NOT-05).
   - Create a `notification_logs` row (`queued`) and enqueue the `deliver_email(log_id)` task after the DB commit, using a `transaction.on_commit`-style helper so emails never go out for rolled-back actions.
3. **`deliver_email` task:** render the template and send it.
   - `ENV=local`: SMTP to Mailpit.
   - Otherwise: SES v2 `send_email` with a configuration set. Attachments (ICS) use raw MIME.
   - Retry with exponential backoff up to 5 times on throttling or 5xx. Record `provider_message_id` and `sent`.
4. **SES events:** create a configuration set that publishes Delivery, Bounce and Complaint events to an SNS topic, which posts to `POST /api/webhooks/ses`.
   - Verify the SNS message signature and auto-confirm the subscription.
   - Update the log status. Add hard bounces and complaints to `email_suppressions`.
5. **Sender setup:**
   - Verify the domain in SES and publish the DKIM CNAMEs.
   - Add SPF (`include:amazonses.com`) and DMARC (`p=none` to start, then tighten).
   - Use a custom MAIL FROM subdomain.
   - From: `One Academy <hello@<domain>>`, Reply-To: support address.
   - Request SES **production access** (leaves the sandbox) in week 2, describing transactional use, bounce handling and opt-in. Approval can take about a day.
6. **Links in emails:** absolute URLs from `APP_BASE_URL`, with UTM `utm_source=email&utm_medium=transactional&utm_campaign=<template_key>`.
7. **Preview tooling:** a dev-only route `GET /api/dev/emails/{key}` renders each template with sample context, so templates can be checked in a browser.

## Frontend steps

1. **`/account` → Communication tab** (module 02): marketing opt-in switch. Transactional emails can't be turned off, and the tab says so.
2. Admin user detail (module 11) shows that user's recent `notification_logs`, so support can answer "I didn't get the email" (FR-NOT-08).

## Tests

- Suppressed addresses aren't sent and are logged as `suppressed`.
- Marketing category is skipped without consent.
- Emails are not enqueued when the surrounding transaction rolls back.
- Every template renders with its sample context (a parametrised test over all keys), and HTML and text both contain the main link.
- The SES webhook rejects invalid SNS signatures; a bounce adds a suppression.
- `deliver_email` retries on a throttling error, then succeeds.

## Done when
- [ ] Locally, every template appears in Mailpit and looks right on mobile width
- [ ] Staging sends real email through SES with DKIM passing (check the headers in Gmail)
- [ ] A test bounce (`bounce@simulator.amazonses.com`) is recorded and suppressed
- [ ] SES production access is approved before week 4

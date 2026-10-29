# 27 · Platform hardening and scale

**Phase:** mixed P2/P3; pick items as risk or growth demands. Several are triggered by specific events (first external instructor, first institution, first breach scare, traffic growth).
**Goal:** the security, compliance, content-protection, operations and scale work deferred from the MVP.
**BRD:** FR-AUTH-04, -09, -12; FR-ROLE-02 (custom role UI), -03; FR-ADM-05, -30, -31; FR-CRS-22, -23, -24; FR-CERT-07, -08; FR-WEB-18; FR-INST-11; FR-PAY-05; SEC-11, -13; NFR-06, -12, -15; LEG-08

## Items

| # | Item | Phase | Trigger to start |
|---|---|---|---|
| 1 | Two-factor authentication | P2 | before external instructors or more staff get access |
| 2 | Admin IP allow-list (optional) | P2 | with 2FA |
| 3 | Custom roles editor, permission audit | P2 | when more staff join |
| 4 | Impersonation ("log in as") | P2 | support volume grows |
| 5 | Feature flags | P2 | before risky launches (AI, community) |
| 6 | Data export tools and DPDP automation | P2 | before volume makes manual handling slow |
| 7 | Content protection: PDF stamping, dynamic watermark, DRM | P1 stamping / P2 rest | piracy observed or premium launches |
| 8 | Certificate revocation and Open Badges | P2 / P3 | misconduct case / institutional demand |
| 9 | Search upgrade to Meilisearch | P2 | catalogue + blog > ~300 items or search complaints |
| 10 | Infrastructure resilience: RDS Multi-AZ, Redis replica, second NAT, WAF tuning | P2 | revenue justifies cost / uptime misses |
| 11 | Penetration test and security review | P2 | before major launch or institutional contracts |
| 12 | Hindi and regional languages | P3 (Q-12) | demand validated |
| 13 | LinkedIn login | P2 | low effort, add with 1 |
| 14 | SSO (SAML/OIDC) and LMS (LTI 1.3) for institutions | P2–P3 | institution requests it |
| 15 | International payments and GDPR | P3 | international learners |
| 16 | Dark mode | P2 | design system mature |

## 1. Two-factor authentication (FR-AUTH-09, SEC-11)

- TOTP (RFC 6238) with `pyotp`; `user_mfa` table (`user_id`, `secret` encrypted, `enabled_at`, `last_used_step`) and `mfa_recovery_codes` (hashed, single use).
- Mandatory for roles with any `admin.*`, `order.manage`, `payout.manage`, `instructor` permissions; optional for learners.
- Login: password/Google → if MFA required, a short-lived `mfa_pending` session state → TOTP or recovery code → full session. Reject reused time steps.
- "Remember this device for 30 days" via a signed device cookie.
- Admin can reset a user's MFA with reason (audited).

## 2. Admin IP allow-list

- Optional setting: CIDR list; requests to `/api/admin/*` from other IPs return 403 (still behind auth). Implement in middleware using the client IP from CloudFront headers (trust only CloudFront).

## 3. Custom roles and permission audit (FR-ROLE-02, -03)

- UI to create roles from the permission list with descriptions; system roles not editable. Permission changes write audit logs (FR-ROLE-03) and clear permission caches.

## 4. Impersonation (FR-ADM-05)

- Permission `user.impersonate` (super admin only by default). Requires a reason; creates a separate session flagged `impersonated_by`, max 30 minutes, shows a banner in the UI, blocks payments, password/email changes and data export during impersonation. Every request in that session is logged with both user IDs. Mention impersonation in the privacy policy.

## 5. Feature flags (FR-ADM-30)

- `feature_flags` table (`key`, `enabled`, `rollout_pct`, `allowed_roles`, `allowed_user_ids`); cached in Redis; evaluated server-side and exposed to the web via `/api/auth/me`. Admin UI toggles with audit. Remove flags after rollout.

## 6. Data export and DPDP automation (FR-AUTH-11, FR-ADM-31, LEG-01)

- **Self-service data export:** Celery job assembles a ZIP (JSON per entity: profile, consents, orders, invoices, enrolments, progress, quiz attempts, certificates, doubts, tickets, community posts, AI conversations) and emails a 24-hour link.
- **Deletion:** grace period (7 days, cancellable) → anonymise personal fields (name → "Deleted user", email → hashed placeholder), delete files, remove community content or anonymise per policy, revoke sessions. **Retain** invoices and financial records required by tax law (anonymise where allowed). Log the deletion request and completion.
- **Retention jobs:** delete unverified accounts after 90 days (BR-14), purge AI message content after its retention window, purge old logs.
- **Admin exports** for all major entities (FR-ADM-31), audited.

## 7. Content protection (FR-CRS-22 to -24, R-04)

- **PDF stamping (P1 deferred):** on download, a worker or on-the-fly service stamps "Licensed to <name> <email>, <date>" on each page footer (pypdf + reportlab overlay), caches per user/file for 24 h.
- **Dynamic watermark (P2):** an overlay in the player showing the learner's email at random positions every few seconds (deterrent; not tamper-proof). For stronger protection, use the video provider's forensic watermarking if available.
- **DRM (P2):** Mux DRM or VdoCipher (Widevine/FairPlay) for premium courses; required for native offline downloads (module 26). Keep the video provider behind the module 05 interface.
- **Account sharing signals:** alert when one account streams from many distinct IPs/devices in a short window; combine with the concurrent-session limit (BR-05).

## 8. Certificates (FR-CERT-07, -08)

- **Revocation:** admin action with a reason (misconduct, issued in error); verify page shows "revoked"; learner notified; audited (ETH-05).
- **Open Badges 3.0 / verifiable credentials (P3):** issue a signed badge JSON alongside the PDF for import into wallets and LinkedIn; host issuer profile and verification endpoints.

## 9. Search upgrade (FR-CAT-03, §22)

- Meilisearch (self-hosted on ECS with an EBS/EFS volume, or Meilisearch Cloud). Index courses, bundles, sessions, instructors, blog posts, resources, help articles. Sync via Celery on change + nightly full reindex. Keep the Postgres FTS path as a fallback. Typo tolerance, facets and synonyms ("SEM" ↔ "structural equation modelling").

## 10. Infrastructure resilience (NFR-06 to -08)

- RDS Multi-AZ (automatic failover), larger instance as needed, read replica for reports (module 20).
- ElastiCache with a replica and automatic failover; move Celery broker to it or to Amazon SQS if Redis becomes a bottleneck.
- NAT gateway per AZ.
- WAF tuning: bot control, geo rules if abuse appears.
- Load test at 2× projected peak each quarter.

## 11. Penetration test (SEC-13)

- Hire an external tester (CERT-In empanelled auditors are a common choice in India, and some institutions ask for it). Scope: web app, API, admin, payment flows, file uploads, mobile app when it exists. Fix all high/critical findings and retest. Keep the report for institutional due diligence.

## 12. Languages (FR-WEB-18, NFR-15, Q-12)

- Strings already go through `react-i18next` (module 01). Add `hi` translations, a language switcher, `hreflang` tags and localised pre-rendered routes (`/hi/...`). Course content stays per-course (a course has one `language`); catalogue filter by language exists from module 04. Email templates get language variants (module 18).

## 13. LinkedIn login (FR-AUTH-04)

- OpenID Connect "Sign in with LinkedIn" via Authlib, same linking rules as Google.

## 14. SSO and LMS (FR-AUTH-12, FR-INST-11)

- **SSO:** per-institution SAML 2.0 (python3-saml) or OIDC configuration; JIT provisioning into the institution (module 23); domain-based routing on the login page.
- **LTI 1.3:** act as an LTI tool so Moodle and other LMSs can launch One Academy courses with grade passback (Assignment and Grade Services). Use a maintained LTI 1.3 library for Python.

## 15. International (FR-PAY-05, LEG-08)

- Stripe (or Razorpay international) as a second `PaymentProvider`; USD prices per product; currency by billing country; invoices for exports of services (zero-rated under LUT, confirm with CA). GDPR review (lawful basis, DPA with vendors, data transfer terms) before targeting EU/UK learners.

## 16. Dark mode (NFR-12)

- Tokens already defined as CSS variables (module 01): add a dark token set, a theme toggle (system / light / dark) stored per user, and contrast checks.

## Done when
Each item has its own PR checklist. Track status in `docs/decisions.md` (date started, decision, date shipped).

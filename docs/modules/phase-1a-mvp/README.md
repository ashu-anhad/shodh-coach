# Phase 1a · MVP launch

**When:** weeks 1–4 (2 weeks development, 1 week testing, 1 week deployment)
**Team:** founder + Claude Code
**Outcome:** a live platform where scholars discover courses, sign up, pay, learn with secure video, take quizzes, earn verifiable certificates and join live sessions, run from an admin back office.
**Schedule:** [`../../timeline.md`](../../timeline.md)

## Modules in build order

| Week | Day | Module |
|---|---|---|
| 1 | 1 | [00 Foundation](00-foundation.md), [01 Frontend shell](01-frontend-shell.md), staging from [13 Deployment](13-deployment.md) |
| 1 | 2 | [02 Identity and access](02-identity-access.md) |
| 1 | 3 | [04 Catalogue and public site](04-catalogue-public-site.md) |
| 1 | 4 | [05 Course builder and video](05-course-builder-video.md), [06 Learning and progress](06-learning-progress.md) |
| 1 | 5 | [07 Commerce and checkout](07-commerce-checkout.md) (mock provider), [06](06-learning-progress.md) dashboard |
| 2 | 6 | [07](07-commerce-checkout.md) invoices, [10 Notifications](10-notifications.md) |
| 2 | 7 | [07](07-commerce-checkout.md) bundles and coupons, [03 Profile and roadmap](03-profile-roadmap.md) |
| 2 | 8 | [08 Assessments and certificates](08-assessments-certificates.md) |
| 2 | 9 | [09 Live sessions](09-live-sessions.md) |
| 2 | 10 | [11 Admin back office](11-admin-backoffice.md), feature freeze |
| 3 | 11–12 | [07](07-commerce-checkout.md) Razorpay (test mode) |
| 3 | 13–15 | [12 Testing and QA](12-testing-qa.md) with the [payment matrix](../../qa/payment-matrix.md) |
| 4 | 16–20 | [13 Deployment](13-deployment.md) production and launch |

## Deliberately not in this phase

Refunds in the app, memberships, doubts and tickets, mentoring bookings, WhatsApp/SMS and mobile OTP, assignments, full reports. Each has a manual interim process (see the timeline) and is built in [Phase 1b](../phase-1b-complete-p1/README.md).

## Exit criteria

- [ ] Every module's "Done when" list is ticked
- [ ] Week 3 exit criteria in [module 12](12-testing-qa.md) are met
- [ ] Go-live checklist in [module 13](13-deployment.md) is complete
- [ ] First paying learners have bought, learned and received certificates in production

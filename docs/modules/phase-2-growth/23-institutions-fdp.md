# 23 · Institutions (B2B) and FDP

**Phase:** P2. Target: month 6–8. Until then, institutional deals are handled manually: admin enrolments plus offline orders (module 11, Q-13).
**Goal:** universities and colleges buy seat licences, onboard scholars in bulk, assign courses with deadlines, track progress, download accreditation-ready reports, run Faculty Development Programmes, and pay by invoice.
**BRD:** FR-INST-01 to -09, -12 (P2); FR-INST-10, -11 (P3); FR-REF-07; FR-AUTH-12 (SSO, P2→module 27); BR-11; UJ-08; persona "Dean Sharma"; O-7

## Scope

| In | Deferred |
|---|---|
| Institution accounts and admins, contracts with seats/products/validity, seat allocation and reassignment, bulk onboarding (CSV, invite link, email domain), groups (department, batch), assignments with deadlines, institution dashboard and reports (PDF/Excel), co-branded certificates and light portal branding, private cohorts and sessions, proforma and tax invoices with PO numbers, bank-transfer payment, FDP module | SSO and LMS/LTI integration (P3, module 27), custom courses hosted for an institution (P3), full white-label domain |

## Data model

| Table | Key columns | Notes |
|---|---|---|
| `institutions` | `id`, `slug`, `name`, `type` (`university` / `college` / `research_centre`), `address`, `state_code`, `gstin`, `logo_key`, `brand_color`, `email_domains` (text[]), `status` | FR-INST-01 |
| `institution_admins` | `institution_id`, `user_id`, `role` (`owner` / `admin` / `viewer`) | role `institution_admin` |
| `institution_contracts` | `id`, `institution_id`, `contract_no`, `starts_on`, `ends_on`, `seat_count`, `price_paise`, `po_number`, `billing_contact`, `status` (`draft` / `active` / `expired` / `cancelled`), `notes` | |
| `contract_products` | `contract_id`, `product_type` (`course` / `bundle`), `product_id` | |
| `institution_groups` | `id`, `institution_id`, `name`, `type` (`department` / `batch` / `fdp`), `parent_id` | |
| `institution_members` | `id`, `institution_id`, `user_id` (nullable until accepted), `email`, `name`, `enrolment_no`, `group_ids` (uuid[]), `status` (`invited` / `active` / `removed`), `invited_at`, `joined_at` | |
| `seat_allocations` | `id`, `contract_id`, `member_id`, `allocated_at`, `revoked_at`, `revoke_reason` | active seats ≤ `seat_count` (row lock on contract) |
| `institution_assignments` | `id`, `institution_id`, `contract_id`, `target_type` (`member` / `group`), `target_id`, `product_type`, `product_id`, `due_on`, `created_by` | FR-INST-04 |
| `invite_links` | `id`, `institution_id`, `group_id`, `token_hash`, `expires_at`, `max_uses`, `uses` | |

Enrolments created by institutional access use `source = institution`, `source_ref_id = seat_allocation_id`, `expires_at = contract.ends_on`.

## Rules

- **Seats (FR-INST-02):** allocating a seat creates enrolments for all contract products (or for assigned products only, per contract setting). Revoking a seat revokes those grants.
- **Reassignment (BR-11):** a seat can be reassigned only if the original member completed less than a set percentage (default 10%) of assigned content; otherwise the seat stays consumed.
- **Joining:** members join via an emailed invite, an invite link, or by signing up with an email in `email_domains` (auto-joins as `invited`, admin approval optional).
- **Privacy:** institution admins see their members' progress, scores, attendance and certificates for **contract products only**. Tell members this at join time and record consent (DPDP purpose limitation).
- **Expiry:** at `ends_on`, institutional grants expire; learners keep certificates and progress, and can buy access personally.

## API (main endpoints)

| Area | Endpoints |
|---|---|
| Institution admin (`/api/org/{slug}/...`) | `members` (list, invite, CSV upload, remove), `groups` CRUD, `seats` (allocate, revoke, reassign), `assignments` CRUD, `dashboard`, `reports/{type}?format=pdf|xlsx`, `invoices`, `branding` (logo, colour), `invite-links` |
| Learner | `POST /api/org/join/{token}`, `GET /api/me/institutions` |
| Platform admin | institutions CRUD, contracts CRUD (activate generates proforma), contract products, admins, `POST /api/admin/institutions/{id}/invoices` (from contract), mark paid (bank transfer, PO) |

## Backend steps

1. Migrations; role `institution_admin`; a dependency `require_institution_role(slug, min_role)`.
2. **CSV onboarding (FR-INST-03):** columns `name, email, enrolment_no, group`. Validate all rows first (format, duplicates, seats available); return an error report; on confirm, create members and send invites in a Celery batch (module 18 notify). Idempotent by email.
3. Seat service with row locks, reassignment rule, enrolment grant/revoke via module 06.
4. Assignment service: group targets expand to current and future members of the group; due-date reminders to learners (beat, 7 and 1 days before) and an overdue list for admins.
5. **Dashboard (FR-INST-05):** per group and per learner: enrolled, started, progress %, completed, quiz average, live attendance, certificates. Built from module 20 summary tables filtered to members.
6. **Reports (FR-INST-06):** templates for "Coursework completion" and "FDP participation" with institution logo, period, per-learner table, totals, signature line; PDF (WeasyPrint) and Excel (openpyxl).
7. **Co-branding (FR-INST-07):** certificates issued to institutional learners include the institution logo; the learner app shows the institution logo and colour in the header when accessed through `/org/{slug}` or when the user belongs to one institution.
8. **Private cohorts and sessions (FR-INST-08):** module 19 cohorts and module 09 sessions gain `institution_id`; visibility limited to members.
9. **Invoicing (FR-INST-09, FR-REF-07):** proforma invoice on contract activation (not a tax invoice, separate series); tax invoice when payment is recorded or per the contract's billing terms; B2B invoices include the institution GSTIN and PO number; payment by bank transfer recorded against the invoice.
10. **FDP module (FR-INST-12):** an FDP is a cohort or workshop with `type = fdp`: registration list (CSV), attendance per session (manual or Zoom report), assessment (module 08 quiz), and bulk participation certificates for attendees meeting the minimum attendance.

## Frontend steps

1. **Institution portal** (`/org/:slug`, `InstitutionLayout` with their logo): Dashboard, Members, Groups, Seats, Assignments, Reports, Invoices, Settings.
2. **Members:** table with group filter, invite dialog, CSV upload with a validation preview step, invite link generator with QR code for classrooms.
3. **Seats:** usage bar (used / total), allocate to selected members, revoke and reassign with the BR-11 rule explained inline.
4. **Assignments:** pick group or members → products → due date; progress per assignment.
5. **Dashboard:** tiles and a sortable learner table with progress bars; drill into a learner.
6. **Reports:** choose type, group, period → download PDF or Excel.
7. **Learner side:** "Assigned by <institution>" badges and due dates on the dashboard; join-by-link page with privacy notice.
8. **Platform admin:** institution and contract management, proforma and invoice generation, payment recording.
9. **Institutional enquiry form** (module 04) links into a CRM-lite list in admin.

## Tests

- Seat limit holds under concurrent allocation; revoke frees a seat; reassignment blocked above the threshold.
- CSV import reports every bad row and imports nothing on failure; re-import is idempotent.
- Domain auto-join only for listed domains.
- Institution admins can't see members of another institution, or non-contract courses of their own members.
- Contract expiry expires grants but keeps certificates.
- B2B invoice includes GSTIN and PO; proforma and tax invoice series are separate.
- FDP certificates issued only to attendees meeting the minimum attendance.

## Done when
- [ ] A pilot institution onboards 100 scholars by CSV, assigns RPE coursework with a deadline, tracks progress and downloads a completion report with its logo
- [ ] An FDP runs with registration, attendance, assessment and bulk certificates
- [ ] The contract is invoiced with PO and GSTIN and paid by bank transfer

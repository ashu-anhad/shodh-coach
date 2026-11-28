import { sql } from "drizzle-orm";

import type { Db } from "./db/client";
import { rowsOf } from "./db/rows";

/**
 * Read-only checks that the data still adds up (B7). "fail" means something is wrong with money, access or numbering and
 * needs a person; "warn" means something needs attention (stuck jobs, an idle scheduler). Nothing here changes data.
 * Run against a database with `npm run db:verify`; the sample data must pass (tested).
 */
export interface CheckResult { name: string; level: "fail" | "warn"; count: number; sample: string[] }

interface Check { name: string; level: "fail" | "warn"; query: ReturnType<typeof sql> }

const CHECKS: Check[] = [
  { name: "paid orders above zero without an invoice number", level: "fail", query: sql`select order_no as ref from orders where status in ('paid', 'partially_refunded', 'refunded') and total_paise > 0 and invoice_no is null` },
  { name: "orders whose total differs from the sum of their items", level: "fail", query: sql`select o.order_no as ref from orders o join order_items i on i.order_id = o.id group by o.id, o.order_no, o.total_paise having sum(i.total_paise) <> o.total_paise` },
  { name: "orders refunded beyond their total", level: "fail", query: sql`select order_no as ref from orders where refunded_paise > total_paise or refunded_paise < 0` },
  { name: "invoice numbers issued beyond the invoice counter (numbering out of step)", level: "fail", query: sql`select 'invoice' as ref from counters c where c.name = 'invoice' and (select count(*) from orders where invoice_no is not null) > c.value` },
  { name: "credit note numbers issued beyond the credit note counter", level: "fail", query: sql`select 'credit_note' as ref from counters c where c.name = 'credit_note' and (select count(*) from refunds where credit_note_no is not null) > c.value` },
  { name: "active purchased enrolments whose order is not paid", level: "fail", query: sql`select e.id as ref from enrolments e join orders o on o.id = e.order_id where e.status = 'active' and e.source = 'purchase' and o.status not in ('paid', 'partially_refunded')` },
  { name: "live sessions whose seat count differs from their registrations", level: "fail", query: sql`select s.slug as ref from live_sessions s left join session_registrations r on r.session_id = s.id and r.status = 'registered' group by s.id, s.slug, s.registered having count(r.id) <> s.registered` },
  { name: "live sessions with more seats taken than capacity", level: "fail", query: sql`select slug as ref from live_sessions where capacity is not null and registered > capacity` },
  { name: "coupons whose use count is below their recorded redemptions", level: "fail", query: sql`select c.code as ref from coupons c join coupon_redemptions r on r.coupon_id = c.id group by c.id, c.code, c.used having count(r.id) > c.used` },
  { name: "mentors booked twice at overlapping times", level: "fail", query: sql`select a.id as ref from bookings a join bookings b on a.mentor_id = b.mentor_id and a.id < b.id and a.status = 'booked' and b.status = 'booked' and a.starts_at < b.starts_at + make_interval(mins => b.duration_min) and b.starts_at < a.starts_at + make_interval(mins => a.duration_min)` },
  { name: "no active super admin", level: "fail", query: sql`select 'super_admin' as ref where not exists (select 1 from users where 'super_admin' = any(roles) and status = 'active')` },
  { name: "payments flagged for a refund", level: "warn", query: sql`select o.order_no as ref from payments p join orders o on o.id = p.order_id where p.status in ('needs_refund', 'amount_mismatch')` },
  { name: "jobs that failed after every retry", level: "warn", query: sql`select kind || ' ' || id as ref from jobs where status = 'failed'` },
  { name: "unpaid orders more than an hour past expiry (is the scheduler running?)", level: "warn", query: sql`select order_no as ref from orders where status = 'pending' and expires_at < now() - interval '1 hour'` },
  { name: "schedules more than 10 minutes overdue (is the scheduler running?)", level: "warn", query: sql`select name as ref from schedules where enabled and next_run_at < now() - interval '10 minutes'` },
];

export async function runDataChecks(db: Db): Promise<CheckResult[]> {
  const out: CheckResult[] = [];
  for (const c of CHECKS) {
    const rows = rowsOf<{ ref: string }>(await db.execute(c.query));
    out.push({ name: c.name, level: c.level, count: rows.length, sample: rows.slice(0, 5).map((r) => String(r.ref)) });
  }
  return out;
}

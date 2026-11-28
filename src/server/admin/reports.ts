import { and, asc, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";

import { STATES } from "~/data/taxonomy";
import { AppError } from "~/lib/errors";
import { gstSplit } from "~/lib/pricing";
import type { Range, Report, ReportKey } from "~/lib/reports";
import { loadOrders, siteSettings } from "../commerce/state";
import type { Db } from "../db/client";
import { rowsOf } from "../db/rows";
import * as t from "../db/schema";
import { csvText, MAX_CSV_ROWS } from "./lists";

/*
 * The admin reports (FR-RPT), computed in the database for a date range in IST. They have the same columns as the
 * prototype's reports (`src/lib/reports.ts`). The GST register splits tax with the shared `gstSplit`, using each line's own
 * rate and the seller state stored on the order, so it matches the invoices that were issued.
 */

const inr = (paise: number) => Math.round(paise) / 100;
const round2 = (n: number) => Math.round(n * 100) / 100;
const istDay = (d: Date | string) => new Date(new Date(d).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
const PAID = ["paid", "partially_refunded", "refunded"] as const;

/** The range as timestamps: from the start of `from` to the end of `to`, in IST. */
export function rangeBounds(r: Range): { start: Date; end: Date } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.from) || !/^\d{4}-\d{2}-\d{2}$/.test(r.to)) throw new AppError("range", "Choose a start and an end date.", 422);
  const start = new Date(`${r.from}T00:00:00+05:30`);
  const end = new Date(new Date(`${r.to}T00:00:00+05:30`).getTime() + 86400e3);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) throw new AppError("range", "The end date must be on or after the start date.", 422);
  if (end.getTime() - start.getTime() > 3 * 366 * 86400e3) throw new AppError("range", "Choose a range of three years or less.", 422);
  return { start, end };
}

async function sales(db: Db, { start, end }: { start: Date; end: Date }): Promise<Report> {
  const where = and(inArray(t.orders.status, [...PAID]), gte(t.orders.paidAt, start), lt(t.orders.paidAt, end));
  const [orders, [sum]] = await Promise.all([
    loadOrders(db, where, MAX_CSV_ROWS),
    db.select({ n: sql<number>`count(*)::int`, gross: sql<number>`coalesce(sum(${t.orders.totalPaise}), 0)::int`, refunded: sql<number>`coalesce(sum(${t.orders.refundedPaise}), 0)::int` }).from(t.orders).where(where),
  ]);
  const names = await namesOf(db, orders.map((o) => o.userId));
  return {
    columns: ["Order", "Date", "Learner", "Items", "Method", "Coupon", "Discount (₹)", "Total (₹)", "Refunded (₹)", "Status"],
    rows: orders.sort((a, b) => a.paidAt!.localeCompare(b.paidAt!)).map((o) => [o.orderNo, istDay(o.paidAt!), names.get(o.userId) ?? o.userId, o.items.map((i) => i.title).join("; "), o.method ?? "", o.couponCode ?? "", inr(o.discountPaise), inr(o.totalPaise), inr(o.refundedPaise ?? 0), o.status]),
    summary: [{ label: "Orders", value: sum.n }, { label: "Gross sales (₹)", value: inr(sum.gross) }, { label: "Refunded (₹)", value: inr(sum.refunded) }, { label: "Net sales (₹)", value: inr(sum.gross - sum.refunded) }],
  };
}

async function gst(db: Db, { start, end }: { start: Date; end: Date }): Promise<Report> {
  const settings = await siteSettings(db);
  const orders = await loadOrders(db, and(isNotNull(t.orders.invoiceNo), gte(t.orders.paidAt, start), lt(t.orders.paidAt, end)), MAX_CSV_ROWS);
  const rows = orders.sort((a, b) => a.invoiceNo!.localeCompare(b.invoiceNo!)).map((o) => {
    const same = o.billing.stateCode === (o.seller?.stateCode ?? settings.tax.stateCode);
    const sum = o.items.map((i) => gstSplit(i.totalPaise, i.gstRateBp ?? settings.tax.defaultRateBp, same)).reduce((a, p) => ({ t: a.t + p.taxablePaise, c: a.c + p.cgstPaise, g: a.g + p.sgstPaise, i: a.i + p.igstPaise }), { t: 0, c: 0, g: 0, i: 0 });
    return [o.invoiceNo!, istDay(o.paidAt!), o.billing.name, o.billing.gstin ?? "", STATES.find((x) => x.code === o.billing.stateCode)?.name ?? o.billing.stateCode, inr(sum.t), inr(sum.c), inr(sum.g), inr(sum.i), inr(o.totalPaise)] as (string | number)[];
  });
  const col = (i: number) => round2(rows.reduce((s, x) => s + (x[i] as number), 0));
  const [credits] = await db.select({ n: sql<number>`count(*)::int` }).from(t.refunds).where(and(eq(t.refunds.status, "approved"), gte(t.refunds.decidedAt, start), lt(t.refunds.decidedAt, end)));
  return {
    columns: ["Invoice", "Date", "Buyer", "Buyer GSTIN", "Place of supply", "Taxable (₹)", "CGST (₹)", "SGST (₹)", "IGST (₹)", "Total (₹)"],
    rows,
    summary: [{ label: "Invoices", value: rows.length }, { label: "Taxable value (₹)", value: col(5) }, { label: "CGST (₹)", value: col(6) }, { label: "SGST (₹)", value: col(7) }, { label: "IGST (₹)", value: col(8) }, { label: "Credit notes", value: credits.n }],
  };
}

async function learners(db: Db, { start, end }: { start: Date; end: Date }): Promise<Report> {
  const rows = rowsOf<{ full_name: string; email: string; created_at: string | Date; stage: string | null; courses: number; completed: number; member: boolean; status: string; onboarded: boolean }>(await db.execute(sql`
    select u.full_name, u.email, u.created_at, s.title as stage, u.status, u.onboarded,
      (select count(*)::int from ${t.enrolments} e where e.user_id = u.id and e.status = 'active') as courses,
      (select count(*)::int from ${t.enrolments} e where e.user_id = u.id and e.status = 'active' and e.completed_at is not null) as completed,
      exists (select 1 from ${t.subscriptions} x where x.user_id = u.id and x.status <> 'expired') as member
    from ${t.users} u left join ${t.stages} s on s.id = (case when u.profile->>'stageId' ~ '^[0-9]{1,6}$' then (u.profile->>'stageId')::int end)
    where 'learner' = any(u.roles) and u.created_at >= ${start.toISOString()}::timestamptz and u.created_at < ${end.toISOString()}::timestamptz
    order by u.created_at limit ${MAX_CSV_ROWS}`));
  const [all] = await db.select({ n: sql<number>`count(*)::int` }).from(t.users).where(sql`'learner' = any(${t.users.roles})`);
  return {
    columns: ["Name", "Email", "Joined", "Stage", "Courses", "Completed", "Membership", "Status"],
    rows: rows.map((u) => [u.full_name, u.email, istDay(u.created_at), u.stage ?? "", u.courses, u.completed, u.member ? "Yes" : "No", u.status]),
    summary: [{ label: "New learners", value: rows.length }, { label: "All learners", value: all.n }, { label: "Onboarded", value: rows.filter((u) => u.onboarded).length }],
  };
}

async function courses(db: Db, { start, end }: { start: Date; end: Date }): Promise<Report> {
  const from = start.toISOString();
  const to = end.toISOString();
  const rows = rowsOf<{ title: string; status: string; lessons: number; fresh: number; active: number; completed: number; rating: string; rating_count: number; sales: number }>(await db.execute(sql`
    select c.title, c.status, c.rating, c.rating_count,
      (select count(*)::int from ${t.lessons} l where l.course_id = c.id) as lessons,
      (select count(*)::int from ${t.enrolments} e where e.course_id = c.id and e.status = 'active' and e.starts_at >= ${from}::timestamptz and e.starts_at < ${to}::timestamptz) as fresh,
      (select count(*)::int from ${t.enrolments} e where e.course_id = c.id and e.status = 'active') as active,
      (select count(*)::int from ${t.enrolments} e where e.course_id = c.id and e.status = 'active' and e.completed_at is not null) as completed,
      (select coalesce(sum(i.total_paise), 0)::int from ${t.orderItems} i join ${t.orders} o on o.id = i.order_id
        where i.type = 'course' and i.ref_id = c.id and o.status in ('paid', 'partially_refunded', 'refunded') and o.paid_at >= ${from}::timestamptz and o.paid_at < ${to}::timestamptz) as sales
    from ${t.courses} c where c.status <> 'archived' order by c.created_at, c.id`));
  const out = rows.map((c) => [c.title, c.status, c.lessons, c.fresh, c.active, `${c.active ? Math.round((c.completed / c.active) * 100) : 0}%`, c.rating_count ? Number(c.rating).toFixed(1) : "", inr(c.sales)] as (string | number)[]);
  return {
    columns: ["Course", "Status", "Lessons", "New enrolments", "All enrolments", "Completed", "Rating", "Sales (₹)"], rows: out,
    summary: [{ label: "Courses", value: out.length }, { label: "New enrolments", value: rows.reduce((s, c) => s + c.fresh, 0) }, { label: "Sales (₹)", value: round2(rows.reduce((s, c) => s + inr(c.sales), 0)) }],
  };
}

async function live(db: Db, { start, end }: { start: Date; end: Date }): Promise<Report> {
  const rows = rowsOf<{ title: string; starts_at: string | Date; type: string; status: string; seated: number; attended: number; feedback: number; avg: string | null }>(await db.execute(sql`
    select s.title, s.starts_at, s.type, s.status,
      (select count(*)::int from ${t.sessionRegistrations} r where r.session_id = s.id and r.status not in ('cancelled', 'waitlist')) as seated,
      (select count(*)::int from ${t.sessionRegistrations} r where r.session_id = s.id and r.status = 'attended') as attended,
      (select count(*)::int from ${t.sessionFeedback} f where f.session_id = s.id) as feedback,
      (select avg(f.rating)::text from ${t.sessionFeedback} f where f.session_id = s.id) as avg
    from ${t.liveSessions} s where s.starts_at >= ${start.toISOString()}::timestamptz and s.starts_at < ${end.toISOString()}::timestamptz order by s.starts_at limit ${MAX_CSV_ROWS}`));
  return {
    columns: ["Session", "Date", "Type", "Status", "Registered", "Attended", "Attendance", "Avg feedback"],
    rows: rows.map((s) => [s.title, istDay(s.starts_at), s.type, s.status, s.seated, s.attended, s.seated ? `${Math.round((s.attended / s.seated) * 100)}%` : "", s.feedback ? Number(s.avg).toFixed(1) : ""]),
    summary: [{ label: "Sessions", value: rows.length }, { label: "Registrations", value: rows.reduce((n, s) => n + s.seated, 0) }],
  };
}

async function support(db: Db, { start, end }: { start: Date; end: Date }): Promise<Report> {
  const from = start.toISOString();
  const to = end.toISOString();
  const rows = rowsOf<{ ticket_no: string; created_at: string | Date; learner: string; category: string; priority: string; status: string; first_reply: string | Date | null }>(await db.execute(sql`
    select k.ticket_no, k.created_at, u.full_name as learner, k.category, k.priority, k.status,
      (select min(m.created_at) from ${t.ticketMessages} m where m.ticket_id = k.id and m.role = 'staff' and not m.internal) as first_reply
    from ${t.tickets} k join ${t.users} u on u.id = k.user_id
    where k.created_at >= ${from}::timestamptz and k.created_at < ${to}::timestamptz order by k.created_at limit ${MAX_CSV_ROWS}`));
  const out = rows.map((k) => [k.ticket_no, istDay(k.created_at), k.learner, k.category, k.priority, k.status, k.first_reply ? Math.round(((new Date(k.first_reply).getTime() - new Date(k.created_at).getTime()) / 3600e3) * 10) / 10 : ""] as (string | number)[]);
  const answered = out.filter((x) => x[6] !== "");
  const [d] = await db.select({ n: sql<number>`count(*)::int`, resolved: sql<number>`count(*) filter (where ${t.doubts.status} = 'resolved')::int` }).from(t.doubts).where(and(gte(t.doubts.createdAt, start), lt(t.doubts.createdAt, end)));
  return {
    columns: ["Ticket", "Opened", "Learner", "Category", "Priority", "Status", "First reply (hours)"], rows: out,
    summary: [{ label: "Tickets", value: out.length }, { label: "Open tickets", value: rows.filter((k) => k.status === "open").length }, { label: "Avg first reply (hours)", value: answered.length ? Math.round((answered.reduce((s, x) => s + (x[6] as number), 0) / answered.length) * 10) / 10 : "None" }, { label: "Doubts", value: d.n }, { label: "Doubts resolved", value: d.resolved }],
  };
}

async function namesOf(db: Db, ids: string[]) {
  const unique = [...new Set(ids)];
  const rows = unique.length ? await db.select({ id: t.users.id, name: t.users.fullName }).from(t.users).where(inArray(t.users.id, unique)).orderBy(asc(t.users.id)) : [];
  return new Map(rows.map((r) => [r.id, r.name]));
}

const BUILDERS: Record<ReportKey, (db: Db, b: { start: Date; end: Date }) => Promise<Report>> = { sales, gst, learners, courses, live, support };

export async function runReport(db: Db, kind: string, range: Range): Promise<Report> {
  const build = BUILDERS[kind as ReportKey];
  if (!build) throw new AppError("not_found", "Unknown report.", 404);
  return build(db, rangeBounds(range));
}

export const reportCsv = (r: Report) => csvText([r.columns, ...r.rows]);

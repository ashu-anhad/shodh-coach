import { and, asc, desc, eq, gte, ilike, inArray, or, sql, type SQL } from "drizzle-orm";

import { AppError } from "~/lib/errors";
import type { AuditEntry, Certificate, Lead, User } from "~/lib/types";
import { toUserDto } from "../auth/users";
import { loadOrders, toRefund, type OrderDto, type RefundDto } from "../commerce/state";
import type { Db } from "../db/client";
import { rowsOf } from "../db/rows";
import * as t from "../db/schema";
import { toCertificate } from "../learning/service";

/*
 * Admin tables searched, filtered, sorted and paged in the database (FR-ADM, NFR performance), so a list never loads every
 * row. Each list names its permission, its sortable columns (by the column keys the admin pages use) and its CSV layout.
 */

export interface ListQuery { q: string; sort?: string; dir: "asc" | "desc"; page: number; size: number; filters: Record<string, string> }
export interface ListPage<R> { rows: R[]; total: number; page: number; size: number }

export type UserListRow = User & { activeCourses: number };
export type OrderListRow = OrderDto & { learnerName: string };
export type RefundListRow = RefundDto & { learnerName: string };
export type AuditListRow = AuditEntry & { actorName: string };
export type DeliveryRow = { id: string; at: string; channel: string; to: string; subject: string; status: string };

interface ListSpec<R> {
  permission: string[];
  fetch: (db: Db, q: ListQuery, limit: number, offset: number) => Promise<{ rows: R[]; total: number }>;
  csv: { header: string[]; row: (r: R) => (string | number)[] };
}

export const MAX_PAGE = 100;
export const MAX_CSV_ROWS = 10_000;
const pattern = (q: string) => `%${q.replace(/[%_\\]/g, "\\$&")}%`;
const dir = (q: ListQuery, col: SQL | ReturnType<typeof sql>) => (q.dir === "asc" ? asc(col as SQL) : desc(col as SQL));
const day = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00+05:30`) : undefined);
const count = sql<number>`count(*) over ()::int`;
const istDate = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);

/** Runs a page query that also returns the full match count in each row (`count(*) over ()`). */
async function paged<T extends { total: number }>(rows: Promise<T[]>) {
  const r = await rows;
  return { rows: r, total: r[0]?.total ?? 0 };
}

const activeCourses = sql<number>`(select count(*)::int from ${t.enrolments} e where e.user_id = ${t.users.id} and e.status = 'active' and (e.expires_at is null or e.expires_at > now()))`;

const users: ListSpec<UserListRow> = {
  permission: ["user.view"],
  async fetch(db, q, limit, offset) {
    const where = and(
      q.q ? or(ilike(t.users.fullName, pattern(q.q)), ilike(t.users.email, pattern(q.q)), ilike(t.users.mobile, pattern(q.q))) : undefined,
      q.filters.role ? sql`${q.filters.role}::role = any(${t.users.roles})` : undefined,
      q.filters.status === "active" || q.filters.status === "blocked" ? eq(t.users.status, q.filters.status) : undefined,
    );
    const sorts: Record<string, SQL> = { name: sql`lower(${t.users.fullName})`, email: sql`lower(${t.users.email})`, roles: sql`array_to_string(${t.users.roles}, ' ')`, courses: activeCourses, joined: sql`${t.users.createdAt}`, status: sql`${t.users.status}` };
    const { rows, total } = await paged(db.select({ u: t.users, courses: activeCourses, total: count }).from(t.users).where(where).orderBy(dir(q, sorts[q.sort ?? ""] ?? sql`${t.users.createdAt}`), asc(t.users.id)).limit(limit).offset(offset));
    return { rows: rows.map((r) => ({ ...toUserDto(r.u), notifPrefs: {} as User["notifPrefs"], activeCourses: r.courses })), total };
  },
  csv: { header: ["Name", "Email", "Mobile", "Roles", "Active courses", "Joined", "Status", "Email verified"], row: (u) => [u.fullName, u.email, u.mobile ?? "", u.roles.join(" "), u.activeCourses, istDate(u.createdAt), u.status, u.emailVerified ? "yes" : "no"] },
};

const orders: ListSpec<OrderListRow> = {
  permission: ["order.view"],
  async fetch(db, q, limit, offset) {
    const since = day(q.filters.from ?? "");
    const where = and(
      q.q ? or(ilike(t.orders.orderNo, pattern(q.q)), ilike(t.users.fullName, pattern(q.q)), sql`${t.orders.billing}->>'email' ilike ${pattern(q.q)}`, ilike(t.orders.paymentRef, pattern(q.q)), ilike(t.orders.invoiceNo, pattern(q.q))) : undefined,
      q.filters.status ? sql`${t.orders.status}::text = ${q.filters.status}` : undefined,
      since ? gte(t.orders.createdAt, since) : undefined,
    );
    const sorts: Record<string, SQL> = { no: sql`${t.orders.orderNo}`, date: sql`${t.orders.createdAt}`, learner: sql`lower(${t.users.fullName})`, method: sql`${t.orders.method}`, total: sql`${t.orders.totalPaise}`, status: sql`${t.orders.status}` };
    const { rows, total } = await paged(db.select({ id: t.orders.id, name: t.users.fullName, total: count }).from(t.orders).innerJoin(t.users, eq(t.users.id, t.orders.userId)).where(where).orderBy(dir(q, sorts[q.sort ?? ""] ?? sql`${t.orders.createdAt}`), desc(t.orders.id)).limit(limit).offset(offset));
    const full = rows.length ? await loadOrders(db, inArray(t.orders.id, rows.map((r) => r.id)), rows.length) : [];
    return { rows: rows.map((r) => ({ ...full.find((o) => o.id === r.id)!, learnerName: r.name })), total };
  },
  csv: { header: ["Order", "Date", "Learner", "Email", "Items", "Method", "Coupon", "Total (₹)", "Refunded (₹)", "Status", "Invoice"], row: (o) => [o.orderNo, istDate(o.createdAt), o.learnerName, o.billing.email, o.items.map((i) => i.title).join("; "), o.method ?? "", o.couponCode ?? "", o.totalPaise / 100, (o.refundedPaise ?? 0) / 100, o.status, o.invoiceNo ?? ""] },
};

const refunds: ListSpec<RefundListRow> = {
  permission: ["order.manage"],
  async fetch(db, q, limit, offset) {
    const where = and(
      q.q ? or(ilike(t.orders.orderNo, pattern(q.q)), ilike(t.users.fullName, pattern(q.q)), ilike(t.refunds.reason, pattern(q.q))) : undefined,
      q.filters.status ? eq(t.refunds.status, q.filters.status) : undefined,
    );
    const sorts: Record<string, SQL> = { order: sql`${t.orders.orderNo}`, learner: sql`lower(${t.users.fullName})`, amount: sql`${t.refunds.amountPaise}`, requested: sql`${t.refunds.createdAt}`, status: sql`${t.refunds.status}` };
    const { rows, total } = await paged(db.select({ r: t.refunds, orderNo: t.orders.orderNo, name: t.users.fullName, total: count }).from(t.refunds).innerJoin(t.orders, eq(t.orders.id, t.refunds.orderId)).innerJoin(t.users, eq(t.users.id, t.refunds.userId)).where(where).orderBy(dir(q, sorts[q.sort ?? ""] ?? sql`${t.refunds.createdAt}`), desc(t.refunds.id)).limit(limit).offset(offset));
    return { rows: rows.map((r) => ({ ...toRefund(r.r, r.orderNo), learnerName: r.name })), total };
  },
  csv: { header: ["Order", "Learner", "Amount (₹)", "Reason", "Requested", "Status", "Credit note"], row: (r) => [r.orderNo, r.learnerName, r.amountPaise / 100, r.reason, istDate(r.createdAt), r.status, r.creditNoteNo ?? ""] },
};

const certificates: ListSpec<Certificate> = {
  permission: ["course.manage"],
  async fetch(db, q, limit, offset) {
    const where = and(
      q.q ? or(ilike(t.certificates.certificateNo, pattern(q.q)), ilike(t.certificates.recipientName, pattern(q.q)), ilike(t.certificates.title, pattern(q.q))) : undefined,
      q.filters.status ? eq(t.certificates.status, q.filters.status) : undefined,
    );
    const sorts: Record<string, SQL> = { number: sql`${t.certificates.certificateNo}`, recipient: sql`lower(${t.certificates.recipientName})`, title: sql`${t.certificates.title}`, type: sql`${t.certificates.type}`, issued: sql`${t.certificates.issuedAt}`, status: sql`${t.certificates.status}` };
    const { rows, total } = await paged(db.select({ c: t.certificates, total: count }).from(t.certificates).where(where).orderBy(dir(q, sorts[q.sort ?? ""] ?? sql`${t.certificates.issuedAt}`), desc(t.certificates.id)).limit(limit).offset(offset));
    return { rows: rows.map((r) => toCertificate(r.c)), total };
  },
  csv: { header: ["Number", "Recipient", "For", "Type", "Issued", "Status"], row: (c) => [c.certificateNo, c.recipientName, c.title, c.type, istDate(c.issuedAt), c.status] },
};

const leads: ListSpec<Lead> = {
  permission: ["lead.view"],
  async fetch(db, q, limit, offset) {
    const where = and(
      q.q ? or(ilike(t.leads.name, pattern(q.q)), ilike(t.leads.email, pattern(q.q)), ilike(t.leads.institution, pattern(q.q)), ilike(t.leads.message, pattern(q.q))) : undefined,
      q.filters.type ? eq(t.leads.type, q.filters.type) : undefined,
      q.filters.status ? eq(t.leads.status, q.filters.status) : undefined,
    );
    const sorts: Record<string, SQL> = { date: sql`${t.leads.createdAt}`, type: sql`${t.leads.type}`, name: sql`lower(${t.leads.name})`, email: sql`lower(${t.leads.email})`, institution: sql`${t.leads.institution}`, status: sql`${t.leads.status}` };
    const { rows, total } = await paged(db.select({ l: t.leads, total: count }).from(t.leads).where(where).orderBy(dir(q, sorts[q.sort ?? ""] ?? sql`${t.leads.createdAt}`), desc(t.leads.id)).limit(limit).offset(offset));
    return { rows: rows.map(({ l }) => ({ id: l.id, type: l.type as Lead["type"], name: l.name ?? undefined, email: l.email, institution: l.institution ?? undefined, message: l.message ?? undefined, status: (l.status as Lead["status"]) ?? "new", note: l.note ?? undefined, createdAt: l.createdAt.toISOString() })), total };
  },
  csv: { header: ["Date", "Type", "Name", "Email", "Institution", "Message", "Status", "Note"], row: (l) => [istDate(l.createdAt), l.type, l.name ?? "", l.email, l.institution ?? "", l.message ?? "", l.status ?? "new", l.note ?? ""] },
};

const audit: ListSpec<AuditListRow> = {
  permission: ["audit.view"],
  async fetch(db, q, limit, offset) {
    const actor = sql`coalesce(${t.users.fullName}, ${t.auditLog.actorId}, 'System')`;
    const where = and(
      q.q ? or(ilike(t.auditLog.action, pattern(q.q)), ilike(t.auditLog.entity, pattern(q.q)), ilike(t.auditLog.detail, pattern(q.q)), sql`${actor} ilike ${pattern(q.q)}`) : undefined,
      q.filters.action ? sql`${t.auditLog.action} like ${`${q.filters.action.replace(/[%_\\]/g, "\\$&")}%`}` : undefined,
    );
    const sorts: Record<string, SQL> = { when: sql`${t.auditLog.createdAt}`, who: sql`lower(${actor})`, action: sql`${t.auditLog.action}`, record: sql`${t.auditLog.entity}` };
    const { rows, total } = await paged(db.select({ a: t.auditLog, name: sql<string>`${actor}`, total: count }).from(t.auditLog).leftJoin(t.users, eq(t.users.id, t.auditLog.actorId)).where(where).orderBy(dir(q, sorts[q.sort ?? ""] ?? sql`${t.auditLog.createdAt}`), desc(t.auditLog.id)).limit(limit).offset(offset));
    return { rows: rows.map(({ a, name }) => ({ id: a.id, actorId: a.actorId ?? "", actorName: name, action: a.action, entity: a.entity, detail: a.detail, createdAt: a.createdAt.toISOString() })), total };
  },
  csv: { header: ["When (UTC)", "Who", "Action", "Record", "Detail"], row: (a) => [a.createdAt, a.actorName, a.action, a.entity, a.detail] },
};

/** Emails (sent, failed, or skipped because the template is off) and in-app notifications, newest first. */
const deliveries: ListSpec<DeliveryRow> = {
  permission: ["content.manage"],
  async fetch(db, q, limit, offset) {
    const search = q.q ? sql`where x."to" ilike ${pattern(q.q)} or x.subject ilike ${pattern(q.q)}` : sql``;
    const skipEmails = q.filters.channel === "in_app" ? sql`where false` : sql``;
    const skipInApp = q.filters.channel === "email" ? sql`and false` : sql``;
    const sorts: Record<string, string> = { at: "at", channel: "channel", to: `"to"`, subject: "subject", status: "status" };
    const order = sql.raw(`${sorts[q.sort ?? ""] ?? "at"} ${q.dir === "asc" ? "asc" : "desc"}, id desc`);
    const rows = rowsOf<DeliveryRow & { total: number; at: Date | string }>(await db.execute(sql`
      select x.*, count(*) over ()::int as total from (
        select id, created_at as at, channel, to_address as "to", subject, status from ${t.emailLog} ${skipEmails}
        union all
        select n.id, n.created_at, 'in_app', u.email, n.title, case when n.read then 'read' else 'delivered' end from ${t.notifications} n join ${t.users} u on u.id = n.user_id where true ${skipInApp}
      ) x ${search} order by ${order} limit ${limit} offset ${offset}`));
    return { rows: rows.map(({ total: _t, ...r }) => (void _t, { ...r, at: new Date(r.at).toISOString() })), total: rows[0]?.total ?? 0 };
  },
  csv: { header: ["When (UTC)", "Channel", "To", "Subject", "Status"], row: (r) => [r.at, r.channel, r.to, r.subject, r.status] },
};

export const LISTS = { users, orders, refunds, certificates, leads, audit, deliveries } as const;
export type ListKind = keyof typeof LISTS;

export function parseListQuery(url: URL): ListQuery {
  const p = url.searchParams;
  const filters: Record<string, string> = {};
  for (const [k, v] of p) if (k.startsWith("f.") && v) filters[k.slice(2)] = v.slice(0, 100);
  const num = (v: string | null, d: number) => (v && /^\d+$/.test(v) ? Number(v) : d);
  return { q: (p.get("q") ?? "").trim().slice(0, 100), sort: p.get("sort")?.slice(0, 40) || undefined, dir: p.get("dir") === "asc" ? "asc" : "desc", page: Math.max(1, num(p.get("page"), 1)), size: Math.min(MAX_PAGE, Math.max(1, num(p.get("size"), 20))), filters };
}

export async function listPage(db: Db, kind: string, permissions: Set<string>, q: ListQuery): Promise<ListPage<unknown>> {
  const spec = LISTS[kind as ListKind] as ListSpec<unknown> | undefined;
  if (!spec) throw new AppError("not_found", "Unknown list.", 404);
  if (!spec.permission.some((p) => permissions.has(p))) throw new AppError("forbidden", "You don't have permission to do this.", 403);
  const { rows, total } = await spec.fetch(db, q, q.size, (q.page - 1) * q.size);
  return { rows, total, page: q.page, size: q.size };
}

/** A spreadsheet cell that starts with = + - @ could run as a formula in Excel; it is prefixed so it stays text. */
const cell = (v: string | number) => {
  const s = typeof v === "number" ? String(v) : /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const csvText = (rows: (string | number)[][]) => rows.map((r) => r.map(cell).join(",")).join("\r\n");

/** Every matching row (up to 10,000) as CSV, in the order shown. */
export async function listCsv(db: Db, kind: string, permissions: Set<string>, q: ListQuery): Promise<string> {
  const spec = LISTS[kind as ListKind] as ListSpec<unknown> | undefined;
  if (!spec) throw new AppError("not_found", "Unknown list.", 404);
  if (!spec.permission.some((p) => permissions.has(p))) throw new AppError("forbidden", "You don't have permission to do this.", 403);
  const { rows } = await spec.fetch(db, q, MAX_CSV_ROWS, 0);
  return csvText([spec.csv.header, ...rows.map(spec.csv.row)]);
}

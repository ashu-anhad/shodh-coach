import { and, desc, eq, gte, inArray, lt, or, sql } from "drizzle-orm";

import type { SiteSettings } from "~/lib/types";
import type { Db } from "../db/client";
import { rowsOf } from "../db/rows";
import * as t from "../db/schema";
import { type Env, loadEnv } from "../env";
import { googleConfigured } from "../providers";
import { listBundles, listTestimonials, pendingNameChanges, siteContent } from "./content";
import { listCoupons, listTemplates, rolePermissionTable } from "./platform";
import { siteSettings } from "../commerce/state";
import { toMentor } from "../live/mentoring";

const DAY = 86400e3;
const n = sql<number>`count(*)::int`;

/** The admin dashboard: the last 30 days, and what needs a decision. Each figure is only computed for people allowed to see it. */
export async function overview(db: Db, perms: Set<string>, now = new Date()) {
  const since = new Date(now.getTime() - 30 * DAY);
  const can = (p: string) => perms.has(p);
  const out: Record<string, number> = {};
  const one = async (key: string, q: Promise<{ v: number }[]>) => void (out[key] = (await q)[0]?.v ?? 0);
  const jobs: Promise<void>[] = [
    one("activeEnrolments", db.select({ v: n }).from(t.enrolments).where(and(eq(t.enrolments.status, "active"), or(sql`${t.enrolments.expiresAt} is null`, sql`${t.enrolments.expiresAt} > ${now.toISOString()}::timestamptz`)))),
  ];
  if (can("order.view")) {
    const paid = and(inArray(t.orders.status, ["paid", "partially_refunded"]), gte(t.orders.paidAt, since));
    jobs.push(one("revenue", db.select({ v: sql<number>`coalesce(sum(${t.orders.totalPaise} - ${t.orders.refundedPaise}), 0)::int` }).from(t.orders).where(paid)), one("orders", db.select({ v: n }).from(t.orders).where(paid)));
  }
  if (can("user.view")) {
    const learner = sql`'learner' = any(${t.users.roles})`;
    jobs.push(one("learners", db.select({ v: n }).from(t.users).where(learner)), one("newLearners", db.select({ v: n }).from(t.users).where(and(learner, gte(t.users.createdAt, since)))));
  }
  if (can("order.manage")) jobs.push(one("refunds", db.select({ v: n }).from(t.refunds).where(eq(t.refunds.status, "requested"))), one("pendingOrders", db.select({ v: n }).from(t.orders).where(eq(t.orders.status, "pending"))));
  if (can("course.manage")) jobs.push(one("review", db.select({ v: n }).from(t.courses).where(eq(t.courses.status, "in_review"))), one("names", db.select({ v: n }).from(t.certificates).where(sql`${t.certificates.nameCorrection}->>'status' = 'pending'`)));
  if (can("support.manage")) {
    jobs.push(one("tickets", db.select({ v: n }).from(t.tickets).where(eq(t.tickets.status, "open"))));
    jobs.push(one("doubts", db.select({ v: n }).from(t.doubts).where(and(inArray(t.doubts.status, ["open", "reopened", "in_progress"]), lt(t.doubts.createdAt, new Date(now.getTime() - 2 * DAY))))));
  }
  if (can("lead.view")) jobs.push(one("leads", db.select({ v: n }).from(t.leads).where(eq(t.leads.status, "new"))));
  await Promise.all(jobs);
  const recent = can("audit.view")
    ? (await db.select({ a: t.auditLog, name: t.users.fullName }).from(t.auditLog).leftJoin(t.users, eq(t.users.id, t.auditLog.actorId)).orderBy(desc(t.auditLog.createdAt)).limit(8))
        .map(({ a, name }) => ({ id: a.id, actorId: a.actorId ?? "", actorName: name ?? "System", action: a.action, entity: a.entity, detail: a.detail, createdAt: a.createdAt.toISOString() }))
    : [];
  return { metrics: out, recent };
}

/** Google sign-in is switched on by the server environment, not by saved settings, so the settings screen shows that. */
function withGoogleStatus(settings: SiteSettings, env: Env): SiteSettings {
  const on = googleConfigured(env);
  return { ...settings, integrations: { ...settings.integrations, google: { enabled: on, clientId: on ? env.GOOGLE_CLIENT_ID! : "" } } };
}

/**
 * What the smaller admin screens edit and the public catalogue leaves out: draft bundles, every testimonial, unpublished
 * pages, templates, coupons, the full settings and the role table. Each part only goes to people allowed to edit it.
 */
export async function adminData(db: Db, perms: Set<string>, env: Env = loadEnv()) {
  const can = (p: string) => perms.has(p);
  const [bundles, content, testimonials, templates, coupons, settings, roles, names, mentors, roleCounts] = await Promise.all([
    can("bundle.manage") ? listBundles(db) : undefined,
    can("content.manage") ? siteContent(db) : undefined,
    can("content.manage") ? listTestimonials(db) : undefined,
    can("content.manage") ? listTemplates(db) : undefined,
    can("coupon.manage") ? listCoupons(db) : undefined,
    can("settings.manage") || can("course.manage") ? siteSettings(db) : undefined,
    can("role.manage") ? rolePermissionTable(db) : undefined,
    can("course.manage") ? pendingNameChanges(db) : undefined,
    can("session.manage") ? mentorDesk(db) : undefined,
    can("role.manage") ? db.execute(sql`select r as role, count(*)::int as n from ${t.users}, unnest(${t.users.roles}) as r group by r`) : undefined,
  ]);
  return {
    ...(bundles ? { bundles } : {}), ...(content ? { siteContent: content } : {}), ...(testimonials ? { testimonials } : {}), ...(templates ? { templates } : {}), ...(coupons ? { coupons } : {}),
    // The certificate screen needs only the certificate section; the settings screen gets everything.
    ...(settings ? { settings: can("settings.manage") ? withGoogleStatus(settings, env) : { certificate: settings.certificate } } : {}),
    ...(roles ? { rolePermissions: roles, roleCounts: Object.fromEntries(rowsOf<{ role: string; n: number }>(roleCounts).map((r) => [r.role, r.n])) } : {}), ...(names ? { nameCorrections: names } : {}), ...(mentors ?? {}),
  };
}

/** Sessions and mentors screen: every mentor profile with its link, booking counts, and people with the mentor role but no profile. */
async function mentorDesk(db: Db) {
  const [rows, counts, candidates] = await Promise.all([
    db.select().from(t.mentors),
    db.select({ mentorId: t.bookings.mentorId, all: n, live: sql<number>`count(*) filter (where ${t.bookings.status} <> 'cancelled')::int` }).from(t.bookings).groupBy(t.bookings.mentorId),
    db.select({ id: t.users.id, fullName: t.users.fullName }).from(t.users).where(and(sql`'mentor' = any(${t.users.roles})`, sql`not exists (select 1 from ${t.mentors} m where m.user_id = ${t.users.id})`)).limit(200),
  ]);
  const people = rows.length ? await db.select({ id: t.users.id, fullName: t.users.fullName }).from(t.users).where(inArray(t.users.id, rows.map((m) => m.userId))) : [];
  return { mentors: rows.map((m) => toMentor(m, true)), mentorBookings: Object.fromEntries(counts.map((c) => [c.mentorId, { all: c.all, live: c.live }])), mentorPeople: [...people, ...candidates], mentorCandidates: candidates.map((c) => c.id) };
}

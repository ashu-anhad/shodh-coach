import { and, asc, desc, eq, gt, ilike, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";

import { checkBlock, checkExtendDays, checkReason, checkRoles, importColumns, MAX_IMPORT_ROWS, parseImportRow } from "~/lib/adminRules";
import { AppError } from "~/lib/errors";
import { parseCsv } from "~/lib/studio";
import type { Enrolment, Role } from "~/lib/types";
import { recordAudit } from "../audit";
import { randomToken, sha256 } from "../auth/crypto";
import { defaultNotifPrefs } from "../auth/service";
import { destroyUserSessions } from "../auth/sessions";
import { toUserDto } from "../auth/users";
import { invalidatePublic } from "../catalogue/cache";
import { loadOrders, toSubscription } from "../commerce/state";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { toCertificate } from "../learning/service";
import { notifyUser, queueEmail } from "../messages";
import { myDoubts } from "../support/doubts";
import { myTickets } from "../support/tickets";

export interface Actor { id: string; permissions: Set<string> }
const DAY = 86400e3;

export const toEnrolment = (e: typeof t.enrolments.$inferSelect): Enrolment => ({
  id: e.id, userId: e.userId, courseId: e.courseId, source: e.source as Enrolment["source"], orderId: e.orderId ?? undefined, startsAt: e.startsAt.toISOString(),
  expiresAt: e.expiresAt?.toISOString() ?? null, status: e.status as Enrolment["status"], completedAt: e.completedAt?.toISOString(),
});

async function target(db: Db, userId: string, lock = false) {
  const q = db.select().from(t.users).where(eq(t.users.id, userId)).limit(1);
  const [u] = lock ? await q.for("update") : await q;
  if (!u) throw new AppError("not_found", "User not found.", 404);
  return u;
}

// ---- Accounts (FR-ADM-02..04) ----

/** Blocking signs the person out everywhere; a blocked account cannot log in (the session check refuses it). */
export async function setBlocked(db: Db, actor: Actor, userId: string, blocked: boolean) {
  await db.transaction(async (tx) => {
    const u = await target(tx, userId, true);
    if (blocked) checkBlock(u, actor.id);
    await tx.update(t.users).set({ status: blocked ? "blocked" : "active" }).where(eq(t.users.id, userId));
    if (blocked) await destroyUserSessions(tx, userId);
    await recordAudit(tx, { actorId: actor.id, action: blocked ? "user.blocked" : "user.unblocked", entity: `User ${u.email}`, detail: blocked ? "Account blocked" : "Account reactivated" });
  });
}

/** A role change applies at the person's next request. The last active super admin can never lose the role. */
export async function setRoles(db: Db, actor: Actor, userId: string, roles: Role[]) {
  const next = [...new Set(roles)];
  await db.transaction(async (tx) => {
    const u = await target(tx, userId, true);
    checkRoles(next, { self: u.id === actor.id });
    if (u.roles.includes("super_admin") && !next.includes("super_admin")) {
      const [others] = await tx.select({ n: sql<number>`count(*)::int` }).from(t.users).where(and(ne(t.users.id, u.id), eq(t.users.status, "active"), sql`'super_admin' = any(${t.users.roles})`));
      if (!others.n) throw new AppError("last_admin", "This is the last super admin. Give someone else the role first.", 422);
    }
    await tx.update(t.users).set({ roles: next }).where(eq(t.users.id, userId));
    await recordAudit(tx, { actorId: actor.id, action: "user.roles_changed", entity: `User ${u.email}`, detail: `Roles: ${next.join(", ")}` });
  });
  invalidatePublic(); // instructors and mentors are listed publicly by role
}

const liveEnrolment = (userId: string, courseId: string, now: Date) =>
  and(eq(t.enrolments.userId, userId), eq(t.enrolments.courseId, courseId), eq(t.enrolments.status, "active"), or(isNull(t.enrolments.expiresAt), gt(t.enrolments.expiresAt, now)));

/** Access given by staff (a scholarship, a support fix). `days` overrides the course's own access length. */
export async function grantEnrolment(db: Db, actor: Actor, userId: string, courseId: string, days: number | undefined, now = new Date()) {
  if (days !== undefined) checkExtendDays(days);
  await db.transaction(async (tx) => {
    const u = await target(tx, userId);
    const [c] = await tx.select().from(t.courses).where(eq(t.courses.id, courseId)).limit(1);
    if (!c || c.status === "draft" || c.status === "archived") throw new AppError("not_found", "User or course not found.", 404);
    if ((await tx.select({ id: t.enrolments.id }).from(t.enrolments).where(liveEnrolment(userId, courseId, now))).length) throw new AppError("already", "This learner already has access to the course.", 409);
    const length = days ?? c.accessDays;
    // Earlier access that ran out is closed so the new enrolment can open (one active enrolment per source).
    await tx.update(t.enrolments).set({ status: "expired" }).where(and(eq(t.enrolments.userId, userId), eq(t.enrolments.courseId, courseId), eq(t.enrolments.status, "active"), lte(t.enrolments.expiresAt, now)));
    await tx.insert(t.enrolments).values({ userId, courseId, source: "admin", startsAt: now, expiresAt: length ? new Date(now.getTime() + length * DAY) : null, status: "active" });
    await tx.update(t.courses).set({ enrolmentCount: sql`${t.courses.enrolmentCount} + 1` }).where(eq(t.courses.id, courseId));
    await notifyUser(tx, userId, "learning", "You were enrolled in a course", c.title, `/learn/${c.slug}`);
    await recordAudit(tx, { actorId: actor.id, action: "enrolment.granted", entity: `User ${u.email}`, detail: `Enrolled in ${c.title}${length ? ` for ${length} days` : " (lifetime)"}` });
  });
  invalidatePublic();
}

async function enrolmentFor(tx: Db, id: string) {
  const [e] = await tx.select().from(t.enrolments).where(eq(t.enrolments.id, id)).for("update").limit(1);
  if (!e) throw new AppError("not_found", "Enrolment not found.", 404);
  return e;
}

/** Adds days from the current end (or from now, if access already ran out). Lifetime access stays lifetime. */
export async function extendEnrolment(db: Db, actor: Actor, enrolmentId: string, days: number, now = new Date()) {
  checkExtendDays(days);
  await db.transaction(async (tx) => {
    const e = await enrolmentFor(tx, enrolmentId);
    if (e.status === "revoked" || e.status === "refunded") throw new AppError("revoked", "This access was taken back. Enrol the learner again instead.", 409);
    if (!e.expiresAt && e.status === "active") throw new AppError("lifetime", "This access is already lifetime.", 409);
    // Reopening expired access must not clash with a newer active enrolment from the same source.
    const clash = e.status !== "active" && (await tx.select({ id: t.enrolments.id }).from(t.enrolments).where(and(eq(t.enrolments.userId, e.userId), eq(t.enrolments.courseId, e.courseId), eq(t.enrolments.source, e.source), eq(t.enrolments.status, "active"), ne(t.enrolments.id, e.id)))).length;
    if (clash) throw new AppError("already", "This learner already has access to the course.", 409);
    const base = e.expiresAt && e.expiresAt > now ? e.expiresAt.getTime() : now.getTime();
    await tx.update(t.enrolments).set({ expiresAt: new Date(base + days * DAY), status: "active" }).where(eq(t.enrolments.id, e.id));
    await recordAudit(tx, { actorId: actor.id, action: "enrolment.extended", entity: `Enrolment ${e.id}`, detail: `Extended by ${days} days` });
  });
}

export async function revokeEnrolment(db: Db, actor: Actor, enrolmentId: string, reason: string) {
  checkReason(reason);
  await db.transaction(async (tx) => {
    const e = await enrolmentFor(tx, enrolmentId);
    if (e.status !== "active") throw new AppError("not_active", "This access is not active.", 409);
    await tx.update(t.enrolments).set({ status: "revoked" }).where(eq(t.enrolments.id, e.id));
    await recordAudit(tx, { actorId: actor.id, action: "enrolment.revoked", entity: `Enrolment ${e.id}`, detail: reason.trim() });
  });
}

async function resetLink(tx: Db, userId: string, appUrl: string, hours: number, now: Date) {
  const plain = randomToken();
  await tx.insert(t.authTokens).values({ token: sha256(plain), userId, kind: "reset_password", expiresAt: new Date(now.getTime() + hours * 3600e3) });
  return `${appUrl}/reset-password?token=${plain}`;
}

export async function sendPasswordReset(db: Db, actor: Actor, userId: string, appUrl: string, now = new Date()) {
  await db.transaction(async (tx) => {
    const u = await target(tx, userId);
    if (u.status !== "active") throw new AppError("blocked", "This account is blocked. Unblock it first.", 409);
    await queueEmail(tx, u.email, "account.reset_password", { name: u.fullName, link: await resetLink(tx, u.id, appUrl, 1, now) }, now);
    await recordAudit(tx, { actorId: actor.id, action: "user.password_reset_sent", entity: `User ${u.email}`, detail: "Reset link emailed" });
  });
}

/** Bulk-creates learners from CSV (`name,email,mobile`). Existing emails and mobiles are skipped; each new person is emailed a link to choose a password. */
export async function importUsers(db: Db, actor: Actor, text: string, appUrl: string, now = new Date()): Promise<{ created: number; skipped: number; errors: string[] }> {
  const rows = parseCsv(text).filter((r) => r.some((c) => c.trim()));
  const { start, idx } = importColumns(rows);
  if (rows.length - start > MAX_IMPORT_ROWS) throw new AppError("too_many", `Import at most ${MAX_IMPORT_ROWS} people at a time.`, 422);
  const errors: string[] = [];
  let created = 0;
  let skipped = 0;
  await db.transaction(async (tx) => {
    for (let i = start; i < rows.length; i++) {
      const row = parseImportRow(rows[i], idx);
      if (typeof row === "string") { errors.push(`Row ${i + 1}: ${row}`); continue; }
      const [u] = await tx.insert(t.users).values({ email: row.email, fullName: row.name, mobile: row.mobile ?? null, roles: ["learner"], notifPrefs: defaultNotifPrefs(), createdAt: now }).onConflictDoNothing().returning();
      if (!u) { skipped++; continue; }
      await queueEmail(tx, u.email, "account.invited", { name: u.fullName, link: await resetLink(tx, u.id, appUrl, 7 * 24, now) }, now);
      created++;
    }
    await recordAudit(tx, { actorId: actor.id, action: "user.imported", entity: "Users", detail: `${created} created, ${skipped} skipped, ${errors.length} errors` });
  });
  return { created, skipped, errors: errors.slice(0, 50) };
}

/** Everything about one person for the admin's 360 view (FR-ADM-03). */
export async function user360(db: Db, userId: string) {
  const u = await target(db, userId);
  const [enrolments, orders, tickets, doubts, certificates, subs, trail] = await Promise.all([
    db.select().from(t.enrolments).where(eq(t.enrolments.userId, userId)).orderBy(desc(t.enrolments.startsAt)),
    loadOrders(db, eq(t.orders.userId, userId), 200),
    myTickets(db, userId),
    myDoubts(db, userId),
    db.select().from(t.certificates).where(eq(t.certificates.userId, userId)).orderBy(desc(t.certificates.issuedAt)),
    db.select().from(t.subscriptions).where(eq(t.subscriptions.userId, userId)),
    db.select().from(t.auditLog).where(or(ilike(t.auditLog.entity, `%${u.email.replace(/[%_\\]/g, "\\$&")}%`), ilike(t.auditLog.entity, `%${u.id}%`))).orderBy(desc(t.auditLog.createdAt)).limit(10),
  ]);
  const courseIds = [...new Set(enrolments.map((e) => e.courseId))];
  const courses = courseIds.length ? await db.select({ id: t.courses.id, title: t.courses.title }).from(t.courses).where(inArray(t.courses.id, courseIds)).orderBy(asc(t.courses.title)) : [];
  return {
    user: toUserDto(u), enrolments: enrolments.map(toEnrolment), courseTitles: Object.fromEntries(courses.map((c) => [c.id, c.title])), orders: orders.reverse(), tickets, doubts,
    certificates: certificates.map(toCertificate), subscription: subs[0] ? toSubscription(subs[0]) : null,
    trail: trail.map((a) => ({ id: a.id, actorId: a.actorId ?? "", action: a.action, entity: a.entity, detail: a.detail, createdAt: a.createdAt.toISOString() })),
  };
}

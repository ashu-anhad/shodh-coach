import { hash } from "@node-rs/argon2";
import { sql } from "drizzle-orm";

import { createSeedState } from "~/data/seed";
import { membershipOf } from "~/lib/selectors";
import { doubtDueAt, tierOf } from "~/lib/support";
import type { AppState } from "~/lib/types";
import type { Db } from "./db/client";
import * as t from "./db/schema";

const d = (iso?: string | null) => (iso ? new Date(iso) : null);
const dd = (iso: string) => new Date(iso);

/** Inserts in chunks so one statement never gets too large. */
async function insertAll<T>(rows: T[], insert: (chunk: T[]) => Promise<unknown>, size = 200) {
  for (let i = 0; i < rows.length; i += size) await insert(rows.slice(i, i + size));
}

/** Removes every row, in an order that respects foreign keys, so the loader can be run again on a development database. */
export async function wipe(db: Db) {
  await db.execute(sql`truncate table ${sql.join([t.users, t.stages, t.categories, t.bundles, t.courses, t.resources, t.testimonials, t.helpArticles, t.liveSessions, t.plans, t.coupons, t.rolePermissions, t.notificationTemplates, t.appSettings, t.auditLog, t.leads, t.jobs, t.schedules, t.emailLog, t.files].map((x) => sql`${x}`), sql`, `)} restart identity cascade`);
  await db.execute(sql`update counters set value = 0`);
}

/** Loads the prototype's sample data (the same data the browser demo uses) into the database. Passwords are hashed with argon2. */
export async function seedDatabase(db: Db, state: AppState = createSeedState()) {
  const passwords = new Map<string, string>();
  for (const p of new Set(state.users.map((u) => u.password).filter(Boolean))) passwords.set(p, "");
  const userRows = await Promise.all(state.users.map(async (u) => ({
    id: u.id, email: u.email, passwordHash: u.password ? await hash(u.password) : null, fullName: u.fullName, mobile: u.mobile ?? null, avatarUrl: u.avatarUrl ?? null, roles: u.roles, status: u.status,
    emailVerified: u.emailVerified, onboarded: u.onboarded, policiesAccepted: u.policiesAccepted, marketingOptIn: u.marketingOptIn, timeZone: u.timeZone ?? null, profile: u.profile ?? null,
    notifPrefs: u.notifPrefs, deletionRequestedAt: d(u.deletionRequestedAt), lastLoginAt: d(u.lastLoginAt), createdAt: dd(u.createdAt),
  })));
  void passwords;
  await insertAll(userRows, (c) => db.insert(t.users).values(c));
  await db.insert(t.stages).values(state.stages.map((s) => ({ id: s.id, slug: s.slug, title: s.title, summary: s.summary, outcomes: s.outcomes })));
  await db.insert(t.categories).values(state.categories);
  await insertAll(Object.entries(state.rolePermissions).flatMap(([role, perms]) => perms.map((permission) => ({ role: role as (typeof t.roleEnum.enumValues)[number], permission }))), (c) => db.insert(t.rolePermissions).values(c));

  // Courses, instructors, curriculum
  await insertAll(state.courses, (c) => db.insert(t.courses).values(c.map((x) => ({
    id: x.id, slug: x.slug, title: x.title, subtitle: x.subtitle, description: x.description, outcomes: x.outcomes, audience: x.audience, prerequisites: x.prerequisites, faqs: x.faqs, type: x.type, level: x.level,
    language: x.language, stageId: x.stageId, categoryId: x.categoryId, tools: x.tools, pricePaise: x.pricePaise, compareAtPaise: x.compareAtPaise ?? null, saleEndsAt: d(x.saleEndsAt), gstRateBp: x.gstRateBp,
    accessDays: x.accessDays, status: x.status, publishedAt: d(x.publishedAt), rating: String(x.rating), ratingCount: x.ratingCount, enrolmentCount: x.enrolmentCount, hue: x.hue, badges: x.badges, cohort: x.cohort ?? null,
    sequential: !!x.sequential, seoTitle: x.seoTitle ?? null, seoDescription: x.seoDescription ?? null, reviewNote: x.reviewNote ?? null,
  }))));
  await insertAll(state.courses.flatMap((c) => c.instructorIds.map((userId, position) => ({ courseId: c.id, userId, position }))), (c) => db.insert(t.courseInstructors).values(c));
  await insertAll(state.courses.flatMap((c) => c.sections.map((s, position) => ({ id: s.id, courseId: c.id, title: s.title, position }))), (c) => db.insert(t.sections).values(c));
  await insertAll(state.courses.flatMap((c) => c.sections.flatMap((s) => s.lessons.map((l, position) => ({
    id: l.id, sectionId: s.id, courseId: c.id, title: l.title, type: l.type, durationMin: l.durationMin, isPreview: l.isPreview, dripDays: l.dripDays ?? null, body: l.body ?? null, url: l.url ?? null,
    quizId: l.quizId ?? null, assignmentId: l.assignmentId ?? null, liveSessionId: l.liveSessionId ?? null, resourceIds: l.resourceIds ?? [], videoName: l.videoName ?? null, position,
  })))), (c) => db.insert(t.lessons).values(c));
  await insertAll(state.quizzes, (c) => db.insert(t.quizzes).values(c));
  await insertAll(state.assignments, (c) => db.insert(t.assignments).values(c));

  await db.insert(t.instructorProfiles).values(state.instructors.map((i) => ({ userId: i.userId, headline: i.headline, bio: i.bio, credentials: i.credentials, isLead: !!i.isLead })));
  await db.insert(t.testimonials).values(state.testimonials.map((x) => ({ id: x.id, name: x.name, roleLine: x.roleLine, quote: x.quote, courseId: x.courseId ?? null, featured: x.featured, consent: x.consent })));
  await db.insert(t.helpArticles).values(state.helpArticles.map((a) => ({ id: a.id, slug: a.slug, category: a.category, title: a.title, body: a.body, helpful: a.helpful })));
  await db.insert(t.bundles).values(state.bundles.map((b) => ({ id: b.id, slug: b.slug, title: b.title, subtitle: b.subtitle, description: b.description, type: b.type, stageId: b.stageId ?? null, extras: b.extras, pricePaise: b.pricePaise, isLearningPath: b.isLearningPath, status: b.status, hue: b.hue })));
  await db.insert(t.bundleCourses).values(state.bundles.flatMap((b) => b.courseIds.map((courseId, position) => ({ bundleId: b.id, courseId, position }))));
  await insertAll(state.resources, (c) => db.insert(t.resources).values(c.map((r) => ({ id: r.id, title: r.title, description: r.description, kind: r.kind, stageId: r.stageId, discipline: r.discipline, access: r.access, courseId: r.courseId ?? null, sizeKb: r.sizeKb, format: r.format, downloads: r.downloads }))));

  // Commerce
  await db.insert(t.plans).values(state.plans.map((p) => ({ id: p.id, code: p.code, name: p.name, tagline: p.tagline, monthlyPaise: p.monthlyPaise, annualPaise: p.annualPaise, features: p.features, highlight: !!p.highlight, includesAllCourses: p.includesAllCourses, liveAccess: p.liveAccess, discountPct: p.discountPct })));
  await db.insert(t.coupons).values(state.coupons.map((c) => ({ id: c.id, code: c.code, type: c.type, value: c.value, maxDiscountPaise: c.maxDiscountPaise ?? null, minOrderPaise: c.minOrderPaise ?? null, startsAt: dd(c.startsAt), endsAt: dd(c.endsAt), usageLimit: c.usageLimit ?? null, perUserLimit: c.perUserLimit ?? null, used: c.used, firstPurchaseOnly: c.firstPurchaseOnly, active: c.active })));
  await db.insert(t.orders).values(state.orders.map((o) => ({ id: o.id, orderNo: o.orderNo, userId: o.userId, subtotalPaise: o.subtotalPaise, discountPaise: o.discountPaise, totalPaise: o.totalPaise, couponCode: o.couponCode ?? null, status: o.status, billing: o.billing, method: o.method ?? null, paymentRef: o.paymentRef ?? null, invoiceNo: o.invoiceNo ?? null, failureReason: o.failureReason ?? null, refundedPaise: o.refundedPaise ?? 0, createdAt: dd(o.createdAt), paidAt: d(o.paidAt) })));
  await db.insert(t.orderItems).values(state.orders.flatMap((o) => o.items.map((i) => ({ orderId: o.id, type: i.type, refId: i.id, title: i.title, billing: i.billing ?? null, unitPaise: i.unitPaise, discountPaise: i.discountPaise, totalPaise: i.totalPaise }))));
  await db.insert(t.subscriptions).values(state.subscriptions.map((s) => ({ id: s.id, userId: s.userId, planId: s.planId, billing: s.billing, status: s.status, startedAt: dd(s.startedAt), currentPeriodEnd: dd(s.currentPeriodEnd), cancelAtPeriodEnd: s.cancelAtPeriodEnd, orderId: s.orderId ?? null })));
  if (state.refunds.length) await db.insert(t.refunds).values(state.refunds.map((r) => ({ id: r.id, orderId: r.orderId, userId: r.userId, amountPaise: r.amountPaise, itemIds: r.itemIds, reason: r.reason, status: r.status, creditNoteNo: r.creditNoteNo ?? null, note: r.note ?? null, createdAt: dd(r.createdAt), decidedAt: d(r.decidedAt) })));

  // Learning
  await insertAll(state.enrolments, (c) => db.insert(t.enrolments).values(c.map((e) => ({ id: e.id, userId: e.userId, courseId: e.courseId, source: e.source, orderId: e.orderId ?? null, startsAt: dd(e.startsAt), expiresAt: d(e.expiresAt), status: e.status, completedAt: d(e.completedAt) }))));
  await insertAll(state.progress, (c) => db.insert(t.lessonProgress).values(c.map((p) => ({ userId: p.userId, lessonId: p.lessonId, courseId: p.courseId, status: p.status, positionSec: p.positionSec, completedAt: d(p.completedAt) }))));
  if (state.quizAttempts.length) await db.insert(t.quizAttempts).values(state.quizAttempts.map((a) => ({ id: a.id, userId: a.userId, quizId: a.quizId, courseId: a.courseId, answers: a.answers, scorePct: a.scorePct, passed: a.passed, createdAt: dd(a.createdAt) })));
  if (state.submissions.length) await db.insert(t.submissions).values(state.submissions.map((s) => ({ id: s.id, assignmentId: s.assignmentId, courseId: s.courseId, userId: s.userId, text: s.text, fileName: s.fileName ?? null, status: s.status, grade: s.grade ?? null, feedback: s.feedback ?? null, submittedAt: dd(s.submittedAt), gradedAt: d(s.gradedAt) })));
  const userIds = new Set(state.users.map((u) => u.id));
  await insertAll(state.reviews, (c) => db.insert(t.reviews).values(c.map((r) => ({ id: r.id, courseId: r.courseId, userId: r.userId && userIds.has(r.userId) ? r.userId : null, authorName: r.authorName, rating: r.rating, text: r.text, reply: r.reply ?? null, status: r.status, createdAt: dd(r.createdAt) }))));
  await db.insert(t.certificates).values(state.certificates.map((c) => ({ id: c.id, certificateNo: c.certificateNo, userId: c.userId, courseId: c.courseId ?? null, bundleId: c.bundleId ?? null, recipientName: c.recipientName, title: c.title, hours: String(c.hours), type: c.type, issuedAt: dd(c.issuedAt), status: c.status, revokedReason: c.revokedReason ?? null, nameCorrection: c.nameCorrection ?? null })));
  await db.insert(t.announcements).values(state.announcements.map((a) => ({ id: a.id, courseId: a.courseId, authorId: a.authorId, title: a.title, body: a.body, createdAt: dd(a.createdAt) })));

  // Live sessions, mentoring, support
  await db.insert(t.liveSessions).values(state.sessions.map((s) => ({ id: s.id, slug: s.slug, title: s.title, description: s.description, type: s.type, startsAt: dd(s.startsAt), durationMin: s.durationMin, hostIds: s.hostIds, capacity: s.capacity ?? null, registered: s.registered, access: s.access, courseId: s.courseId ?? null, stageId: s.stageId ?? null, pricePaise: s.pricePaise ?? null, joinUrl: s.joinUrl, status: s.status, recordingAvailable: !!s.recordingAvailable, materials: s.materials })));
  await db.insert(t.sessionRegistrations).values(state.registrations.map((r) => ({ id: r.id, sessionId: r.sessionId, userId: r.userId ?? null, name: r.name, email: r.email, status: r.status, createdAt: dd(r.createdAt) })));
  if (state.sessionFeedback.length) await db.insert(t.sessionFeedback).values(state.sessionFeedback.map((f) => ({ id: f.id, sessionId: f.sessionId, userId: f.userId, rating: f.rating, comment: f.comment, createdAt: dd(f.createdAt) })));
  await db.insert(t.mentors).values(state.mentors.map((m) => ({ userId: m.userId, headline: m.headline, bio: m.bio, expertise: m.expertise, tools: m.tools, languages: m.languages, price30Paise: m.price30Paise, price60Paise: m.price60Paise, rating: String(m.rating), ratingCount: m.ratingCount, weekly: m.weekly, bufferMin: m.bufferMin, maxPerDay: m.maxPerDay, meetingUrl: m.meetingUrl ?? `https://meet.example.com/shodhcoach-${m.userId}` })));
  if (state.bookings.length) await db.insert(t.bookings).values(state.bookings.map((b) => ({ id: b.id, mentorId: b.mentorId, userId: b.userId, startsAt: dd(b.startsAt), durationMin: b.durationMin, agenda: b.agenda, attachments: b.attachments, pricePaise: b.pricePaise, paidWith: b.paidWith, orderId: b.orderId ?? null, status: b.status, meetingUrl: b.meetingUrl, notes: b.notes ?? null, actionItems: b.actionItems, rescheduledCount: b.rescheduledCount, createdAt: dd(b.createdAt), cancelledAt: d(b.cancelledAt) })));
  await db.insert(t.doubts).values(state.doubts.map((x) => ({ id: x.id, userId: x.userId, courseId: x.courseId ?? null, lessonId: x.lessonId ?? null, title: x.title ?? null, category: x.category ?? null, text: x.text, attachments: x.attachments ?? [], status: x.status, rating: x.rating ?? null, assigneeId: x.assigneeId ?? null, escalated: !!x.escalated, createdAt: dd(x.createdAt), dueAt: doubtDueAt(x, tierOf(state.plans.find((p) => p.id === membershipOf(state.subscriptions, x.userId, new Date(x.createdAt))?.planId)?.code)) })));
  const replies = state.doubts.flatMap((x) => x.replies.map((r) => ({ id: r.id, doubtId: x.id, authorId: r.by, authorName: r.byName, role: r.role, text: r.text, createdAt: dd(r.createdAt) })));
  if (replies.length) await db.insert(t.doubtReplies).values(replies);
  await db.insert(t.tickets).values(state.tickets.map((x) => ({ id: x.id, ticketNo: x.ticketNo, userId: x.userId, category: x.category, priority: x.priority, subject: x.subject, status: x.status, assigneeId: x.assigneeId ?? null, createdAt: dd(x.createdAt), updatedAt: dd(x.updatedAt) })));
  await db.insert(t.ticketMessages).values(state.tickets.flatMap((x) => [...x.messages.map((m) => ({ id: m.id, ticketId: x.id, authorId: m.by, authorName: m.byName, role: m.role, internal: false, text: m.text, createdAt: dd(m.createdAt) })), ...(x.internalNotes ?? []).map((n) => ({ id: n.id, ticketId: x.id, authorId: n.by, authorName: n.byName, role: "staff", internal: true, text: n.text, createdAt: dd(n.createdAt) }))]));
  await insertAll(state.leads, (c) => db.insert(t.leads).values(c.map((l) => ({ id: l.id, type: l.type, name: l.name ?? null, email: l.email, institution: l.institution ?? null, message: l.message ?? null, status: l.status ?? "new", note: l.note ?? null, createdAt: dd(l.createdAt) }))));

  // Platform
  await db.insert(t.notifications).values(state.notifications.map((n) => ({ id: n.id, userId: n.userId, category: n.category, title: n.title, body: n.body, href: n.href ?? null, read: n.read, createdAt: dd(n.createdAt) })));
  await db.insert(t.notificationTemplates).values(state.templates.map((x) => ({ id: x.id, key: x.key, name: x.name, channels: x.channels, subject: x.subject, body: x.body, enabled: x.enabled })));
  await db.insert(t.appSettings).values([{ key: "settings", value: state.settings }, { key: "site_content", value: state.siteContent }]);
  await db.insert(t.auditLog).values(state.audit.map((a) => ({ id: a.id, actorId: a.actorId, action: a.action, entity: a.entity, detail: a.detail, createdAt: dd(a.createdAt) })));
  await db.execute(sql`update counters set value = ${state.counters.order} where name = 'order'`);
  await db.execute(sql`update counters set value = ${state.counters.invoice} where name = 'invoice'`);
  await db.execute(sql`update counters set value = ${state.tickets.reduce((m, x) => Math.max(m, Number(x.ticketNo.replace("TK-", "")) || 0), 0)} where name = 'ticket'`);
  await db.insert(t.schedules).values([
    { name: "session-reminders", kind: "sessions.remind", everySeconds: 900 }, { name: "membership-renewals", kind: "memberships.renew", everySeconds: 3600 },
    { name: "doubt-sla", kind: "doubts.sla", everySeconds: 900 }, { name: "pending-orders", kind: "orders.expire", everySeconds: 120 },
  ]).onConflictDoNothing(); // the commerce migration already adds two of these
}

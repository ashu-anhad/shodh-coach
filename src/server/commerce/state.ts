import { and, asc, eq, gt, inArray, isNull, ne, notInArray, or, sql, type SQL } from "drizzle-orm";

import { DEFAULT_SETTINGS } from "~/data/admin";
import type { AppState, Billing, Coupon, MembershipPlan, Order, OrderItem, Refund, SiteSettings, Subscription } from "~/lib/types";
import { assembleCourses } from "../catalogue/snapshot";
import type { Db } from "../db/client";
import * as t from "../db/schema";

const iso = (d: Date | null | undefined) => d?.toISOString();

// ---- Rows to browser shapes ----

export type OrderRow = typeof t.orders.$inferSelect;
export type ItemRow = typeof t.orderItems.$inferSelect;

export interface OrderDto extends Order {
  kind: string;
  expiresAt?: string;
  /** The seller's tax details printed on the invoice, fixed when it was issued. */
  seller?: SiteSettings["tax"];
  items: (OrderItem & { gstRateBp: number })[];
}

export const toOrder = (o: OrderRow, items: ItemRow[]): OrderDto => ({
  id: o.id, orderNo: o.orderNo, userId: o.userId, kind: o.kind,
  items: items.filter((i) => i.orderId === o.id).map((i) => ({ type: i.type as OrderItem["type"], id: i.refId, title: i.title, billing: (i.billing as OrderItem["billing"]) ?? undefined, unitPaise: i.unitPaise, discountPaise: i.discountPaise, totalPaise: i.totalPaise, gstRateBp: i.gstRateBp })),
  subtotalPaise: o.subtotalPaise, discountPaise: o.discountPaise, totalPaise: o.totalPaise, couponCode: o.couponCode ?? undefined, status: o.status, billing: o.billing as Billing,
  method: (o.method as Order["method"]) ?? undefined, paymentRef: o.paymentRef ?? undefined, invoiceNo: o.invoiceNo ?? undefined, failureReason: o.failureReason ?? undefined, refundedPaise: o.refundedPaise,
  createdAt: o.createdAt.toISOString(), paidAt: iso(o.paidAt), expiresAt: iso(o.expiresAt), seller: (o.seller as SiteSettings["tax"] | null) ?? undefined,
});

export type RefundDto = Refund & { gatewayStatus?: string };

export const toRefund = (r: typeof t.refunds.$inferSelect, orderNo: string): RefundDto => ({
  id: r.id, orderId: r.orderId, orderNo, userId: r.userId, amountPaise: r.amountPaise, itemIds: r.itemIds, reason: r.reason, status: r.status as Refund["status"],
  creditNoteNo: r.creditNoteNo ?? undefined, note: r.note ?? undefined, createdAt: r.createdAt.toISOString(), decidedAt: iso(r.decidedAt), gatewayStatus: r.gatewayStatus ?? undefined,
});

export const toSubscription = (s: typeof t.subscriptions.$inferSelect): Subscription => ({
  id: s.id, userId: s.userId, planId: s.planId, billing: s.billing as Subscription["billing"], status: s.status as Subscription["status"], startedAt: s.startedAt.toISOString(),
  currentPeriodEnd: s.currentPeriodEnd.toISOString(), cancelAtPeriodEnd: s.cancelAtPeriodEnd, orderId: s.orderId ?? undefined,
});

export const toPlan = (p: typeof t.plans.$inferSelect): MembershipPlan => ({ id: p.id, code: p.code as MembershipPlan["code"], name: p.name, tagline: p.tagline, monthlyPaise: p.monthlyPaise, annualPaise: p.annualPaise, features: p.features as string[], highlight: p.highlight || undefined, includesAllCourses: p.includesAllCourses, liveAccess: p.liveAccess, discountPct: p.discountPct });

export const toCoupon = (c: typeof t.coupons.$inferSelect): Coupon => ({
  id: c.id, code: c.code, type: c.type as Coupon["type"], value: c.value, maxDiscountPaise: c.maxDiscountPaise ?? undefined, minOrderPaise: c.minOrderPaise ?? undefined,
  startsAt: c.startsAt.toISOString(), endsAt: c.endsAt.toISOString(), usageLimit: c.usageLimit ?? undefined, perUserLimit: c.perUserLimit ?? undefined, used: c.used, firstPurchaseOnly: c.firstPurchaseOnly, active: c.active,
});

export async function loadOrders(db: Db, where: SQL | undefined, limit = 500): Promise<OrderDto[]> {
  const rows = await db.select().from(t.orders).where(where).orderBy(asc(t.orders.createdAt)).limit(limit);
  const items = rows.length ? await db.select().from(t.orderItems).where(inArray(t.orderItems.orderId, rows.map((o) => o.id))) : [];
  return rows.map((o) => toOrder(o, items));
}

export async function siteSettings(db: Db): Promise<SiteSettings> {
  const [row] = await db.select().from(t.appSettings).where(eq(t.appSettings.key, "settings")).limit(1);
  const saved = (row?.value ?? {}) as Partial<SiteSettings>;
  return { ...DEFAULT_SETTINGS, ...saved, tax: { ...DEFAULT_SETTINGS.tax, ...saved.tax }, refund: { ...DEFAULT_SETTINGS.refund, ...saved.refund } };
}

/**
 * A coupon counts as used by paid orders, and is held by unpaid orders until they expire (anyone's, the buyer's own included),
 * so its last use cannot be sold twice. Orders this checkout replaces do not count.
 */
export async function couponHeld(db: Db, code: string, opts: { userId?: string; except?: string[] }, now: Date): Promise<number> {
  const [held] = await db.select({ n: sql<number>`count(*)::int` }).from(t.orders)
    .where(and(eq(t.orders.couponCode, code), eq(t.orders.status, "pending"), gt(t.orders.expiresAt, now), opts.userId ? eq(t.orders.userId, opts.userId) : undefined, opts.except?.length ? notInArray(t.orders.id, opts.except) : undefined));
  return held.n;
}

export interface Wanted { courseIds?: string[]; bundleIds?: string[]; sessionIds?: string[]; bookingIds?: string[]; couponCode?: string; orderIds?: string[]; /** unpaid orders this checkout will replace */ replacing?: string[] }

/**
 * The slice of the database that the shared pricing rules (`quote`, `checkCoupon`, `refundEligibility` in src/lib/pricing.ts)
 * read, shaped like the browser state so the browser and the server run the same code. Only what is sellable is loaded:
 * published or unlisted courses, published bundles, upcoming paid sessions (others are joined by registering, with their own access rules).
 */
export async function pricingState(db: Db, userId: string | null, wanted: Wanted, now: Date): Promise<AppState> {
  const bundleRows = wanted.bundleIds?.length ? await db.select().from(t.bundles).where(and(inArray(t.bundles.id, wanted.bundleIds), eq(t.bundles.status, "published"))) : [];
  const links = bundleRows.length ? await db.select().from(t.bundleCourses).where(inArray(t.bundleCourses.bundleId, bundleRows.map((b) => b.id))).orderBy(asc(t.bundleCourses.position)) : [];
  const courseIds = [...new Set([...(wanted.courseIds ?? []), ...links.map((l) => l.courseId)])];
  const courseRows = courseIds.length ? await db.select().from(t.courses).where(and(inArray(t.courses.id, courseIds), inArray(t.courses.status, ["published", "unlisted"]))) : [];
  const courses = await assembleCourses(db, courseRows);
  const sessionRows = wanted.sessionIds?.length ? await db.select().from(t.liveSessions).where(and(inArray(t.liveSessions.id, wanted.sessionIds), eq(t.liveSessions.status, "scheduled"), eq(t.liveSessions.access, "paid"), gt(t.liveSessions.startsAt, now))) : [];
  const bookingRows = userId && wanted.bookingIds?.length ? await db.select().from(t.bookings).where(and(inArray(t.bookings.id, wanted.bookingIds), eq(t.bookings.userId, userId))) : [];
  const mentorRows = bookingRows.length ? await db.select({ id: t.users.id, fullName: t.users.fullName }).from(t.users).where(inArray(t.users.id, bookingRows.map((b) => b.mentorId))) : [];

  const plans = await db.select().from(t.plans);
  const couponRows = wanted.couponCode?.trim() ? await db.select().from(t.coupons).where(sql`lower(${t.coupons.code}) = lower(${wanted.couponCode.trim()})`).limit(1) : [];
  const coupons: Coupon[] = [];
  for (const c of couponRows) coupons.push({ ...toCoupon(c), used: c.used + (await couponHeld(db, c.code, { except: wanted.replacing }, now)) });
  const settings = await siteSettings(db);

  const orders = userId ? await loadOrders(db, eq(t.orders.userId, userId)) : [];
  const enrolments = userId ? await db.select().from(t.enrolments).where(and(eq(t.enrolments.userId, userId), eq(t.enrolments.status, "active"), or(isNull(t.enrolments.expiresAt), gt(t.enrolments.expiresAt, now)))) : [];
  const registrations = userId ? await db.select().from(t.sessionRegistrations).where(and(eq(t.sessionRegistrations.userId, userId), ne(t.sessionRegistrations.status, "cancelled"))) : [];
  const progress = userId && courseIds.length ? await db.select().from(t.lessonProgress).where(and(eq(t.lessonProgress.userId, userId), eq(t.lessonProgress.status, "completed"), inArray(t.lessonProgress.courseId, courseIds))) : [];
  const refunds = wanted.orderIds?.length ? await db.select().from(t.refunds).where(inArray(t.refunds.orderId, wanted.orderIds)) : [];

  return {
    courses,
    bundles: bundleRows.map((b) => ({ id: b.id, slug: b.slug, title: b.title, subtitle: b.subtitle, description: b.description, type: b.type as "journey", stageId: b.stageId ?? undefined, courseIds: links.filter((l) => l.bundleId === b.id && courses.some((c) => c.id === l.courseId)).map((l) => l.courseId), extras: b.extras, pricePaise: b.pricePaise, isLearningPath: b.isLearningPath, status: "published", hue: b.hue })),
    sessions: sessionRows.map((s) => ({ id: s.id, slug: s.slug, title: s.title, description: s.description, type: s.type as never, startsAt: s.startsAt.toISOString(), durationMin: s.durationMin, hostIds: s.hostIds, capacity: s.capacity ?? undefined, registered: s.registered, access: s.access, courseId: s.courseId ?? undefined, pricePaise: s.pricePaise ?? undefined, joinUrl: "", status: s.status as never, materials: [] })),
    bookings: bookingRows.map((b) => ({ id: b.id, mentorId: b.mentorId, userId: b.userId, startsAt: b.startsAt.toISOString(), durationMin: b.durationMin, agenda: b.agenda, attachments: b.attachments, pricePaise: b.pricePaise, paidWith: b.paidWith as never, orderId: b.orderId ?? undefined, status: b.status as never, meetingUrl: "", actionItems: [], rescheduledCount: b.rescheduledCount, createdAt: b.createdAt.toISOString() })),
    users: mentorRows.map((m) => ({ id: m.id, fullName: m.fullName }) as AppState["users"][number]),
    plans: plans.map(toPlan),
    coupons,
    orders,
    enrolments: enrolments.map((e) => ({ id: e.id, userId: e.userId, courseId: e.courseId, source: e.source as never, orderId: e.orderId ?? undefined, startsAt: e.startsAt.toISOString(), expiresAt: iso(e.expiresAt) ?? null, status: "active" })),
    registrations: registrations.map((r) => ({ id: r.id, sessionId: r.sessionId, userId: r.userId ?? undefined, name: r.name, email: r.email, status: r.status as never, createdAt: r.createdAt.toISOString() })),
    progress: progress.map((p) => ({ userId: p.userId, lessonId: p.lessonId, courseId: p.courseId, status: "completed", positionSec: p.positionSec, completedAt: iso(p.completedAt) })),
    refunds: refunds.map((r) => toRefund(r, "")),
    settings,
  } as unknown as AppState;
}

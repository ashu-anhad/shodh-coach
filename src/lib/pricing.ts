import { STATES } from "~/data/taxonomy";
import { cartLines } from "./selectors";
import { isEnrolmentLive, allLessons } from "./selectors";
import type { AppState, Billing, CartItem, Coupon, Order, OrderItem } from "./types";

export const DEFAULT_GST_BP = 1800;

/**
 * A seller with no GSTIN is not registered for GST: nothing is charged as GST (prices stay the same, all of it is the
 * price of the service) and the document is a bill of supply instead of a tax invoice.
 */
export const gstRegistered = (tax: { gstin?: string } | undefined) => !!tax?.gstin?.trim();

export type CheckoutItem = CartItem | { type: "membership"; id: string; billing: "monthly" | "annual" } | { type: "mentoring"; id: string }; // mentoring id = booking id

export interface GstSplit {
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
}

/** Prices include GST (FR-PAY-14), so tax is carved out of the total. Same state: CGST and SGST in equal halves; otherwise IGST. */
export function gstSplit(totalPaise: number, rateBp: number, sameState: boolean): GstSplit {
  const taxablePaise = Math.round((totalPaise * 10000) / (10000 + rateBp));
  const tax = totalPaise - taxablePaise;
  if (!sameState) return { taxablePaise, cgstPaise: 0, sgstPaise: 0, igstPaise: tax };
  const cgstPaise = Math.floor(tax / 2);
  return { taxablePaise, cgstPaise, sgstPaise: tax - cgstPaise, igstPaise: 0 };
}

export function sumGst(parts: GstSplit[]): GstSplit {
  return parts.reduce((a, p) => ({ taxablePaise: a.taxablePaise + p.taxablePaise, cgstPaise: a.cgstPaise + p.cgstPaise, sgstPaise: a.sgstPaise + p.sgstPaise, igstPaise: a.igstPaise + p.igstPaise }), { taxablePaise: 0, cgstPaise: 0, sgstPaise: 0, igstPaise: 0 });
}

export type CouponCheck = { ok: true; coupon: Coupon; discountPaise: number } | { ok: false; code: string; message: string };

const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

/** All coupon rules in one place (FR-PRO-01). `eligiblePaise` is the part of the cart the coupon may discount. */
export function checkCoupon(state: AppState, userId: string | null, code: string, subtotalPaise: number, eligiblePaise: number, now: Date): CouponCheck {
  const coupon = state.coupons.find((c) => c.code.toLowerCase() === code.trim().toLowerCase());
  const fail = (c: string, message: string): CouponCheck => ({ ok: false, code: c, message });
  if (!coupon) return fail("coupon_invalid", "That coupon code isn't valid.");
  if (!coupon.active || new Date(coupon.endsAt) < now) return fail("coupon_expired", "This coupon has expired.");
  if (new Date(coupon.startsAt) > now) return fail("coupon_not_started", "This coupon is not active yet.");
  if (coupon.usageLimit !== undefined && coupon.used >= coupon.usageLimit) return fail("coupon_exhausted", "This coupon has been fully used.");
  const paidByMe = userId ? state.orders.filter((o) => o.userId === userId && (o.status === "paid" || o.status === "partially_refunded")) : [];
  if (coupon.perUserLimit !== undefined && paidByMe.filter((o) => o.couponCode === coupon.code).length >= coupon.perUserLimit) return fail("coupon_user_limit", "You have already used this coupon.");
  if (coupon.firstPurchaseOnly && paidByMe.length > 0) return fail("coupon_first_only", "This coupon is only for your first purchase.");
  if (coupon.minOrderPaise && subtotalPaise < coupon.minOrderPaise) return fail("coupon_min_order", `Add ${inr(coupon.minOrderPaise - subtotalPaise)} more to use this coupon.`);
  if (eligiblePaise <= 0) return fail("coupon_not_applicable", "This coupon doesn't apply to the items in your cart.");
  const raw = coupon.type === "percent" ? Math.round((eligiblePaise * coupon.value) / 100) : coupon.value;
  const capped = coupon.maxDiscountPaise ? Math.min(raw, coupon.maxDiscountPaise) : raw;
  return { ok: true, coupon, discountPaise: Math.min(capped, eligiblePaise) };
}

export interface PricedLine {
  key: string;
  type: OrderItem["type"];
  id: string;
  title: string;
  subtitle: string;
  unitPaise: number;
  discountPaise: number;
  totalPaise: number;
  gstRateBp: number;
  href: string;
  hue?: number;
  billing?: "monthly" | "annual";
}

export interface Quote {
  lines: PricedLine[];
  subtotalPaise: number;
  discountPaise: number;
  totalPaise: number;
  coupon?: Coupon;
  couponError?: CouponCheck extends infer C ? (C extends { ok: false } ? C : never) : never;
  notices: string[];
}

/**
 * Prices a cart: drops courses already owned or already inside a bundle in the cart (FR-BUN-07),
 * applies the coupon to courses and bundles, and spreads the discount across lines for the invoice.
 */
export function quote(state: AppState, userId: string | null, items: CheckoutItem[], couponCode: string | undefined, now: Date): Quote {
  const notices: string[] = [];
  const plain = items.filter((i): i is CartItem => i.type === "course" || i.type === "bundle" || i.type === "session");
  const bundlesInCart = state.bundles.filter((b) => plain.some((i) => i.type === "bundle" && i.id === b.id));
  const coveredByBundle = new Set(bundlesInCart.flatMap((b) => b.courseIds));

  const kept: CartItem[] = [];
  for (const item of plain) {
    if (item.type === "course") {
      const title = state.courses.find((c) => c.id === item.id)?.title ?? "A course";
      if (userId && state.enrolments.some((e) => e.userId === userId && e.courseId === item.id && isEnrolmentLive(e, now))) { notices.push(`You already own “${title}”, so it was left out.`); continue; }
      if (coveredByBundle.has(item.id)) { notices.push(`“${title}” is already in a bundle in your cart, so it was left out.`); continue; }
    }
    if (item.type === "session" && userId && state.registrations.some((r) => r.sessionId === item.id && r.userId === userId && r.status !== "cancelled")) {
      notices.push("You already have a ticket for a session in your cart, so it was left out.");
      continue;
    }
    kept.push(item);
  }

  const gstBp = (bp: number) => (gstRegistered(state.settings?.tax) ? bp : 0);
  const lines: PricedLine[] = cartLines(state, kept).map((l) => ({
    key: l.key, type: l.type, id: l.id, title: l.title, subtitle: l.subtitle, unitPaise: l.unitPaise, discountPaise: 0, totalPaise: l.unitPaise,
    gstRateBp: gstBp(l.type === "course" ? (state.courses.find((c) => c.id === l.id)?.gstRateBp ?? DEFAULT_GST_BP) : DEFAULT_GST_BP), href: l.href, hue: l.hue,
  }));
  for (const item of items) {
    if (item.type !== "membership") continue;
    const plan = state.plans.find((p) => p.id === item.id || p.code === item.id);
    if (!plan) continue;
    const paise = item.billing === "annual" ? plan.annualPaise : plan.monthlyPaise;
    lines.push({ key: `membership:${plan.id}`, type: "membership", id: plan.id, title: `${plan.name} membership`, subtitle: item.billing === "annual" ? "Yearly" : "Monthly", unitPaise: paise, discountPaise: 0, totalPaise: paise, gstRateBp: gstBp(DEFAULT_GST_BP), href: "/membership", billing: item.billing });
  }

  for (const item of items) {
    if (item.type !== "mentoring") continue;
    const b = state.bookings.find((x) => x.id === item.id && x.userId === userId);
    if (!b || b.status !== "pending_payment") continue;
    const mentor = state.users.find((u) => u.id === b.mentorId)?.fullName ?? "a mentor";
    lines.push({ key: `mentoring:${b.id}`, type: "mentoring", id: b.id, title: `Mentoring with ${mentor} (${b.durationMin} min)`, subtitle: "1:1 mentoring session", unitPaise: b.pricePaise, discountPaise: 0, totalPaise: b.pricePaise, gstRateBp: gstBp(DEFAULT_GST_BP), href: "/mentoring" });
  }

  const subtotalPaise = lines.reduce((s, l) => s + l.unitPaise, 0);
  const eligible = lines.filter((l) => l.type === "course" || l.type === "bundle");
  const eligiblePaise = eligible.reduce((s, l) => s + l.unitPaise, 0);
  let coupon: Coupon | undefined;
  let couponError: Quote["couponError"];
  let discountPaise = 0;
  if (couponCode?.trim()) {
    const check = checkCoupon(state, userId, couponCode, subtotalPaise, eligiblePaise, now);
    if (check.ok) {
      coupon = check.coupon;
      discountPaise = check.discountPaise;
      let left = discountPaise;
      eligible.forEach((l, i) => {
        const share = i === eligible.length - 1 ? left : Math.floor((discountPaise * l.unitPaise) / eligiblePaise);
        l.discountPaise = share;
        l.totalPaise = l.unitPaise - share;
        left -= share;
      });
    } else couponError = check;
  }
  return { lines, subtotalPaise, discountPaise, totalPaise: subtotalPaise - discountPaise, coupon, couponError, notices };
}

export interface RefundItemCheck {
  key: string;
  title: string;
  eligible: boolean;
  reason: string;
  amountPaise: number;
}

/** Automatic refund eligibility (FR-REF-02), following the refund policy page. */
export function refundEligibility(state: AppState, order: Order, now: Date): { items: RefundItemCheck[]; refundablePaise: number } {
  const { windowDays: REFUND_WINDOW_DAYS, maxConsumedPct: REFUND_MAX_CONSUMED_PCT, sessionHours: SESSION_REFUND_HOURS, membershipHours: MEMBERSHIP_REFUND_HOURS } = state.settings.refund;
  const alreadyRefunded = new Set(state.refunds.filter((r) => r.orderId === order.id && r.status !== "rejected").flatMap((r) => r.itemIds));
  const paidAt = order.paidAt ? new Date(order.paidAt).getTime() : 0;
  const hoursSince = (now.getTime() - paidAt) / 3600e3;
  const items = order.items.map((it): RefundItemCheck => {
    const key = `${it.type}:${it.id}`;
    const base = { key, title: it.title, amountPaise: it.totalPaise };
    const no = (reason: string): RefundItemCheck => ({ ...base, eligible: false, reason });
    if (order.status !== "paid" && order.status !== "partially_refunded") return no("The order is not paid.");
    if (alreadyRefunded.has(key)) return no("A refund was already requested for this item.");
    if (it.totalPaise <= 0) return no("Nothing was paid for this item.");
    if (it.type === "session") {
      const s = state.sessions.find((x) => x.id === it.id);
      if (!s) return no("The session was not found.");
      return new Date(s.startsAt).getTime() - now.getTime() >= SESSION_REFUND_HOURS * 3600e3 ? { ...base, eligible: true, reason: `More than ${SESSION_REFUND_HOURS} hours before the session.` } : no(`Tickets can be refunded until ${SESSION_REFUND_HOURS} hours before the session.`);
    }
    if (it.type === "mentoring") {
      const b = state.bookings.find((x) => x.id === it.id);
      if (!b) return no("The booking was not found.");
      return new Date(b.startsAt).getTime() - now.getTime() >= SESSION_REFUND_HOURS * 3600e3 ? { ...base, eligible: true, reason: `More than ${SESSION_REFUND_HOURS} hours before the session.` } : no(`Bookings can be cancelled with a refund until ${SESSION_REFUND_HOURS} hours before the session.`);
    }
    if (it.type === "membership") return hoursSince <= MEMBERSHIP_REFUND_HOURS ? { ...base, eligible: true, reason: `Within ${MEMBERSHIP_REFUND_HOURS} hours of the first charge.` } : no(`Memberships are refundable within ${MEMBERSHIP_REFUND_HOURS} hours of the first charge. You can cancel renewal at any time.`);
    if (hoursSince > REFUND_WINDOW_DAYS * 24) return no(`The ${REFUND_WINDOW_DAYS}-day refund window has passed.`);
    const courses = it.type === "course" ? state.courses.filter((c) => c.id === it.id) : state.courses.filter((c) => state.bundles.find((b) => b.id === it.id)?.courseIds.includes(c.id));
    const lessonIds = new Set(courses.flatMap((c) => allLessons(c).map((l) => l.id)));
    const done = state.progress.filter((p) => p.userId === order.userId && p.status === "completed" && lessonIds.has(p.lessonId)).length;
    const pct = lessonIds.size ? Math.round((done / lessonIds.size) * 100) : 0;
    return pct < REFUND_MAX_CONSUMED_PCT ? { ...base, eligible: true, reason: `Within ${REFUND_WINDOW_DAYS} days and ${pct}% completed.` } : no(`${pct}% of the content is completed (the limit is under ${REFUND_MAX_CONSUMED_PCT}%).`);
  });
  return { items, refundablePaise: items.filter((i) => i.eligible).reduce((s, i) => s + i.amountPaise, 0) };
}

/** Indian financial year label for invoice numbers: 1 April to 31 March. */
export function financialYear(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 5.5 * 3600e3);
  const start = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${start}-${String(start + 1).slice(2)}`;
}

/** GSTIN format check (15 characters). It does not verify the number with the GST portal. */
export const GSTIN_PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface BillingInput extends Billing {
  acceptTerms: boolean;
}

/** Billing details rules, shared by the checkout form and the server. */
export function validateBilling(b: BillingInput): string | null {
  if (b.name.trim().length < 2) return "Enter the billing name.";
  if (!EMAIL.test(b.email.trim())) return "Enter a valid email address.";
  if (!STATES.some((s) => s.code === b.stateCode)) return "Choose your state. It decides how GST is shown on the invoice.";
  if (b.address.trim().length < 5) return "Enter your billing address.";
  if (b.gstin && !GSTIN_PATTERN.test(b.gstin.trim().toUpperCase())) return "That GSTIN doesn't look right. It has 15 characters, for example 27AAAAA0000A1Z5.";
  if (!b.acceptTerms) return "Accept the Terms and the Refund policy to continue.";
  return null;
}

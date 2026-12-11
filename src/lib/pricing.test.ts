import { describe, expect, it } from "vitest";

import { createSeedState } from "~/data/seed";
import { checkCoupon, financialYear, GSTIN_PATTERN, gstRegistered, gstSplit, quote, refundEligibility } from "./pricing";

const state = createSeedState();
const NOW = new Date("2026-11-28T10:00:00.000Z");

describe("gstSplit", () => {
  it("carves 18% out of a GST-inclusive price", () => {
    expect(gstSplit(118000, 1800, true)).toEqual({ taxablePaise: 100000, cgstPaise: 9000, sgstPaise: 9000, igstPaise: 0 });
    expect(gstSplit(118000, 1800, false)).toEqual({ taxablePaise: 100000, cgstPaise: 0, sgstPaise: 0, igstPaise: 18000 });
  });
  it("always adds back to the total, even with an odd paisa", () => {
    const s = gstSplit(129900, 1800, true);
    expect(s.taxablePaise + s.cgstPaise + s.sgstPaise).toBe(129900);
  });
});

describe("coupons", () => {
  it("applies percent with a cap and flat with a minimum", () => {
    const pct = checkCoupon(state, "u-new", "WELCOME10", 5_000_000, 5_000_000, NOW);
    expect(pct).toMatchObject({ ok: true, discountPaise: 100000 }); // 10% of 50,000 is capped at 1,000
    expect(checkCoupon(state, "u-new", "SCHOLAR500", 100000, 100000, NOW)).toMatchObject({ ok: false, code: "coupon_min_order" });
    expect(checkCoupon(state, "u-new", "SCHOLAR500", 300000, 300000, NOW)).toMatchObject({ ok: true, discountPaise: 50000 });
  });
  it("rejects expired, unknown, used-up and first-purchase-only cases", () => {
    expect(checkCoupon(state, null, "DIWALI5", 100000, 100000, NOW)).toMatchObject({ code: "coupon_expired" });
    expect(checkCoupon(state, null, "NOPE", 100000, 100000, NOW)).toMatchObject({ code: "coupon_invalid" });
    expect(checkCoupon(state, "u-priya", "WELCOME10", 100000, 100000, NOW)).toMatchObject({ code: "coupon_first_only" });
    const used = { ...state, coupons: state.coupons.map((c) => (c.code === "EARLYBIRD20" ? { ...c, used: 100 } : c)) };
    expect(checkCoupon(used, null, "EARLYBIRD20", 100000, 100000, NOW)).toMatchObject({ code: "coupon_exhausted" });
  });
  it("only discounts courses and bundles", () => {
    expect(checkCoupon(state, null, "EARLYBIRD20", 50000, 0, NOW)).toMatchObject({ code: "coupon_not_applicable" });
  });
});

describe("quote", () => {
  it("leaves out courses already owned or already inside a bundle in the cart", () => {
    const q = quote(state, "u-priya", [{ type: "course", id: "c01" }, { type: "course", id: "c05" }, { type: "bundle", id: "b02" }], undefined, NOW);
    expect(q.lines.map((l) => l.key)).toEqual(["bundle:b02"]); // c01 owned, c05 inside b02
    expect(q.notices).toHaveLength(2);
  });
  it("spreads the discount over lines so the totals add up", () => {
    const q = quote(state, null, [{ type: "course", id: "c05" }, { type: "course", id: "c06" }], "SCHOLAR500", NOW);
    expect(q.discountPaise).toBe(50000);
    expect(q.lines.reduce((s, l) => s + l.totalPaise, 0)).toBe(q.totalPaise);
    expect(q.lines.reduce((s, l) => s + l.discountPaise, 0)).toBe(50000);
  });
  it("prices a membership but never discounts it", () => {
    const q = quote(state, null, [{ type: "membership", id: "p-pro", billing: "annual" }], "WELCOME10", NOW);
    expect(q.totalPaise).toBe(999900);
    expect(q.couponError?.code).toBe("coupon_not_applicable");
  });
  it("charges no GST when the seller has no GSTIN; the price stays the same", () => {
    const items = [{ type: "course" as const, id: "c05" }, { type: "membership" as const, id: "p-pro", billing: "monthly" as const }];
    const registered = quote(state, null, items, undefined, NOW);
    expect(registered.lines.every((l) => l.gstRateBp === 1800)).toBe(true);
    const unregistered = quote({ ...state, settings: { ...state.settings, tax: { ...state.settings.tax, gstin: "  " } } }, null, items, undefined, NOW);
    expect(unregistered.lines.every((l) => l.gstRateBp === 0)).toBe(true);
    expect(unregistered.totalPaise).toBe(registered.totalPaise);
    expect(gstSplit(unregistered.lines[0].totalPaise, 0, true)).toMatchObject({ taxablePaise: unregistered.lines[0].totalPaise, cgstPaise: 0, sgstPaise: 0 });
    expect(gstRegistered({ gstin: "" })).toBe(false);
    expect(gstRegistered({ gstin: "27ABCDE1234F1Z5" })).toBe(true);
  });
});

describe("refund eligibility", () => {
  const order = { ...state.orders[1], paidAt: "2026-11-25T10:00:00.000Z" }; // Priya, c04, paid 3 days ago, 4 lessons done
  it("is eligible inside the window and under the consumed limit", () => {
    const s = { ...state, progress: state.progress.filter((p) => !(p.userId === "u-priya" && p.courseId === "c04")) };
    expect(refundEligibility(s, order, NOW).refundablePaise).toBe(order.totalPaise);
  });
  it("is not eligible after 7 days, or when too much is completed", () => {
    expect(refundEligibility(state, { ...order, paidAt: "2026-11-01T10:00:00.000Z" }, NOW).refundablePaise).toBe(0);
    const heavy = { ...state, progress: state.progress.filter((p) => p.courseId === "c04") };
    expect(refundEligibility(heavy, order, NOW).items[0].eligible).toBe(false);
  });
});

describe("misc", () => {
  it("names the Indian financial year", () => {
    expect(financialYear("2026-11-28T10:00:00.000Z")).toBe("2026-27");
    expect(financialYear("2027-02-10T10:00:00.000Z")).toBe("2026-27");
    expect(financialYear("2026-03-31T10:00:00.000Z")).toBe("2025-26");
  });
  it("checks GSTIN format", () => {
    expect(GSTIN_PATTERN.test("27AAAAA0000A1Z5")).toBe(true);
    expect(GSTIN_PATTERN.test("27AAAAA0000A1")).toBe(false);
  });
});

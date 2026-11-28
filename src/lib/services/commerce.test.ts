import { beforeEach, describe, expect, it, vi } from "vitest";

import { activeEnrolment, membershipOf } from "../selectors";
import { mutate, resetDemo, store } from "../store";
import { login } from "./auth";
import { requestNameCorrection } from "./certificates";
import { cancelRenewal, settleSubscriptions, simulateExpiry, simulateRenewal } from "./membership";
import { createOrder, payOrder, refreshOrder, type BillingInput } from "./orders";
import { decideRefund, requestRefund } from "./refunds";

vi.mock("./base", async (importOriginal) => ({ ...(await importOriginal<typeof import("./base")>()), delay: async () => {} }));

const billing: BillingInput = { name: "Priya Test", email: "priya@demo.shodhcoach.in", stateCode: "27", address: "12 MG Road, Pune", acceptTerms: true };
const state = () => store.getState();

beforeEach(async () => {
  resetDemo();
  await login("priya@demo.shodhcoach.in", "Demo@12345");
});

describe("checkout", () => {
  it("creates a pending order and grants access only after payment", async () => {
    const order = await createOrder({ items: [{ type: "course", id: "c05" }], billing });
    expect(order.status).toBe("pending");
    expect(activeEnrolment(state().enrolments, "u-priya", "c05")).toBeUndefined();
    await payOrder(order.id, "success");
    expect(state().orders.find((o) => o.id === order.id)).toMatchObject({ status: "paid" });
    expect(state().orders.find((o) => o.id === order.id)?.invoiceNo).toMatch(/^SC\/2026-27\/\d{6}$/);
    expect(activeEnrolment(state().enrolments, "u-priya", "c05")).toBeTruthy();
  });

  it("lets a failed payment be retried, without double fulfilment", async () => {
    const invoicedBefore = state().orders.filter((o) => o.invoiceNo).length;
    const order = await createOrder({ items: [{ type: "course", id: "c05" }], billing });
    await payOrder(order.id, "failure", "card");
    expect(state().orders.find((o) => o.id === order.id)).toMatchObject({ status: "pending" });
    expect(state().orders.find((o) => o.id === order.id)?.failureReason).toBeTruthy();
    await payOrder(order.id, "success");
    await payOrder(order.id, "success");
    expect(state().enrolments.filter((e) => e.userId === "u-priya" && e.courseId === "c05")).toHaveLength(1);
    expect(state().orders.filter((o) => o.invoiceNo)).toHaveLength(invoicedBefore + 1);
  });

  it("completes a pending payment when the status is checked", async () => {
    const order = await createOrder({ items: [{ type: "course", id: "c05" }], billing });
    await payOrder(order.id, "pending");
    expect(state().orders.find((o) => o.id === order.id)?.status).toBe("pending");
    await refreshOrder(order.id);
    expect(state().orders.find((o) => o.id === order.id)?.status).toBe("paid");
  });

  it("enrols at once, with no invoice, when the total is zero", async () => {
    mutate((d) => { d.enrolments = d.enrolments.filter((e) => !(e.userId === "u-priya" && e.courseId === "c00")); });
    const order = await createOrder({ items: [{ type: "course", id: "c00" }], billing });
    expect(order).toMatchObject({ status: "paid", method: "free" });
    expect(order.invoiceNo).toBeUndefined();
    expect(activeEnrolment(state().enrolments, "u-priya", "c00")).toBeTruthy();
  });

  it("does not duplicate courses a bundle includes, and keeps the owned one", async () => {
    const order = await createOrder({ items: [{ type: "bundle", id: "b02" }], billing });
    await payOrder(order.id, "success");
    expect(state().enrolments.filter((e) => e.userId === "u-priya" && e.courseId === "c04")).toHaveLength(1);
    expect(activeEnrolment(state().enrolments, "u-priya", "c06")).toBeTruthy();
  });

  it("checks the coupon when the order is created", async () => {
    mutate((d) => { d.coupons.find((c) => c.code === "EARLYBIRD20")!.used = 100; });
    await expect(createOrder({ items: [{ type: "course", id: "c05" }], couponCode: "EARLYBIRD20", billing })).rejects.toMatchObject({ code: "coupon_exhausted" });
    const ok = await createOrder({ items: [{ type: "course", id: "c05" }], couponCode: "SCHOLAR500", billing });
    await payOrder(ok.id, "success");
    expect(state().coupons.find((c) => c.code === "SCHOLAR500")?.used).toBe(88);
  });

  it("validates billing and email verification", async () => {
    await expect(createOrder({ items: [{ type: "course", id: "c05" }], billing: { ...billing, stateCode: "" } })).rejects.toMatchObject({ code: "invalid_billing" });
    await expect(createOrder({ items: [{ type: "course", id: "c05" }], billing: { ...billing, gstin: "BAD" } })).rejects.toMatchObject({ code: "invalid_billing" });
    mutate((d) => { d.users.find((u) => u.id === "u-priya")!.emailVerified = false; });
    await expect(createOrder({ items: [{ type: "course", id: "c05" }], billing })).rejects.toMatchObject({ code: "email_unverified" });
  });
});

describe("refunds", () => {
  it("revokes access and issues a credit note when approved", async () => {
    const order = await createOrder({ items: [{ type: "course", id: "c05" }], billing });
    await payOrder(order.id, "success");
    const refund = await requestRefund(order.id, "I bought the wrong course by mistake.");
    expect(refund.amountPaise).toBe(order.totalPaise);
    await decideRefund(refund.id, true);
    expect(state().refunds[0]).toMatchObject({ status: "approved" });
    expect(state().refunds[0].creditNoteNo).toMatch(/^SC\/CN\//);
    expect(state().orders.find((o) => o.id === order.id)?.status).toBe("refunded");
    expect(activeEnrolment(state().enrolments, "u-priya", "c05")).toBeUndefined();
  });
  it("refuses an ineligible order", async () => {
    const order = await createOrder({ items: [{ type: "course", id: "c05" }], billing });
    await payOrder(order.id, "success");
    mutate((d) => { d.orders.find((o) => o.id === order.id)!.paidAt = "2026-10-01T00:00:00.000Z"; });
    await expect(requestRefund(order.id, "Too late but asking anyway.")).rejects.toMatchObject({ code: "not_eligible" });
  });
});

describe("membership", () => {
  const buy = async () => {
    const order = await createOrder({ items: [{ type: "membership", id: "p-pro", billing: "monthly" }], billing });
    await payOrder(order.id, "success");
  };
  it("opens every course, then closes them at expiry but keeps progress", async () => {
    await buy();
    expect(membershipOf(state().subscriptions, "u-priya")).toBeTruthy();
    expect(activeEnrolment(state().enrolments, "u-priya", "c12")).toBeTruthy();
    await simulateExpiry();
    expect(membershipOf(state().subscriptions, "u-priya")).toBeUndefined();
    expect(activeEnrolment(state().enrolments, "u-priya", "c12")).toBeUndefined();
  });
  it("keeps access to the end of the period after cancelling, then expires", async () => {
    await buy();
    await cancelRenewal();
    expect(state().subscriptions.find((s) => s.userId === "u-priya")?.cancelAtPeriodEnd).toBe(true);
    expect(activeEnrolment(state().enrolments, "u-priya", "c12")).toBeTruthy();
    settleSubscriptions(new Date(Date.now() + 40 * 86400e3));
    expect(activeEnrolment(state().enrolments, "u-priya", "c12", )).toBeUndefined();
  });
  it("goes past due on a failed renewal and recovers on a successful one", async () => {
    await buy();
    await simulateRenewal(false);
    expect(state().subscriptions.find((s) => s.userId === "u-priya")?.status).toBe("past_due");
    expect(membershipOf(state().subscriptions, "u-priya")).toBeTruthy(); // grace period
    await simulateRenewal(true);
    expect(state().subscriptions.find((s) => s.userId === "u-priya")?.status).toBe("active");
  });
});

describe("certificate name correction", () => {
  it("is allowed once", async () => {
    await login("priya@demo.shodhcoach.in", "Demo@12345");
    await requestNameCorrection("ct1", "Priya M. Menon");
    expect(state().certificates.find((c) => c.id === "ct1")?.nameCorrection?.status).toBe("pending");
    await expect(requestNameCorrection("ct1", "Another Name")).rejects.toMatchObject({ code: "already_used" });
  });
});

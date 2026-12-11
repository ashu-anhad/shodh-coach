import { and, eq, inArray, sql } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSeedState } from "~/data/seed";
import { createSession } from "../auth/sessions";
import { type Db, setDatabase } from "../db/client";
import * as t from "../db/schema";
import { createTestDb, queuedEmails } from "../db/testing";
import { handlers as jobHandlers } from "../jobs/handlers";
import { runJobs } from "../jobs/runner";
import { loadEnv } from "../env";
import { mockProviders, paymentProvider } from "../providers";
import { dbFileStore } from "../providers/files";
import { fixedClock, MockEmail, MockGoogle, MockMessages, MockPayments } from "../providers/mock";
import type { Providers } from "../providers/types";
import { seedDatabase } from "../seed";
import * as learning from "../learning/service";
import { certificatePdf, creditNotePdf, invoiceLines, invoicePdf } from "./documents";
import { fulfil } from "./fulfil";
import { commerceHandlers } from "./handlers";
import * as membership from "./membership";
import { adminCommerce, myCommerce } from "./mine";
import * as orders from "./orders";
import * as refunds from "./refunds";
import type { OrderDto } from "./state";

let db: Db;
let close: () => Promise<void>;
const state = createSeedState();
const NOW = new Date("2026-11-28T10:00:00.000Z");
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const gw = new MockPayments();
const FINANCE = "u-finance";
const financeViewer = { id: FINANCE, permissions: new Set(["order.view", "order.manage"]) };
const viewer = (id: string) => ({ id, permissions: new Set<string>() });

const paid = state.courses.filter((c) => c.status === "published" && c.pricePaise > 0);
const [C1, C2, C3, C4, C5, C6] = paid;
const bundle = state.bundles.find((b) => b.status === "published" && b.courseIds.length >= 2 && b.courseIds.every((id) => state.courses.some((c) => c.id === id && c.status === "published")))!;
const free = state.courses.find((c) => c.status === "published" && c.pricePaise === 0)!;

const billingIn = (stateCode: string, extra: Partial<{ gstin: string }> = {}) => ({ name: "Test Scholar", email: "scholar@example.in", stateCode, address: "12 MG Road, Pune", acceptTerms: true, ...extra });
const learners = ["t-a", "t-b", "t-c", "t-d", "t-e", "t-f", "t-g", "t-h", "t-i", "t-j"];

async function enrolments(userId: string, courseId?: string) {
  return db.select().from(t.enrolments).where(and(eq(t.enrolments.userId, userId), courseId ? eq(t.enrolments.courseId, courseId) : undefined, eq(t.enrolments.status, "active")));
}
const flaggedFor = (orderId: string) => db.select().from(t.payments).where(and(eq(t.payments.orderId, orderId), inArray(t.payments.status, ["needs_refund", "amount_mismatch"])));
async function counter(name: string) {
  const [r] = await db.select().from(t.counters).where(eq(t.counters.name, name));
  return r.value;
}
/** Buys through the gateway: create the order, open the payment window, pay, and report back from the browser. */
async function buy(userId: string, items: Parameters<typeof orders.createOrder>[2]["items"], opts: { stateCode?: string; coupon?: string; when?: Date } = {}) {
  const when = opts.when ?? NOW;
  const order = await orders.createOrder(db, userId, { items, couponCode: opts.coupon, billing: billingIn(opts.stateCode ?? "27") }, when);
  if (order.status === "paid") return order;
  const { providerOrderId } = await orders.startPayment(db, gw, userId, order.id, when);
  const { payment, signature } = gw.pay(providerOrderId, "captured", { method: "card" });
  return orders.confirmFromBrowser(db, gw, userId, order.id, { providerOrderId, providerPaymentId: payment.providerPaymentId, signature }, when);
}

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  await seedDatabase(db, state);
  setDatabase(db);
  await db.insert(t.users).values(learners.map((id) => ({ id, email: `${id}@example.in`, fullName: `Learner ${id}`, emailVerified: true, onboarded: true, policiesAccepted: true })));
  await db.insert(t.users).values({ id: "t-unverified", email: "unverified@example.in", fullName: "Not Verified" });
  const window = { startsAt: new Date("2026-01-01"), endsAt: new Date("2027-12-31") };
  await db.insert(t.coupons).values([
    { code: "FREE100", type: "percent", value: 100, ...window },
    { code: "ONEUSE", type: "percent", value: 10, usageLimit: 1, ...window },
    { code: "LIMIT1", type: "percent", value: 10, usageLimit: 1, ...window },
    { code: "PERUSER1", type: "percent", value: 10, perUserLimit: 1, ...window },
  ]);
}, 120000);
afterAll(async () => { setDatabase(undefined); await close(); });

describe("payment matrix (docs/qa/payment-matrix.md) in test mode", () => {
  let p1: OrderDto;
  it("P1 card success: paid, enrolled, one invoice with CGST and SGST, one confirmation email", async () => {
    const invoicesBefore = await counter("invoice");
    p1 = await buy("t-a", [{ type: "course", id: C1.id }]);
    expect(p1.status).toBe("paid");
    expect(p1.totalPaise).toBe(C1.pricePaise);
    expect(p1.invoiceNo).toMatch(/^SC\/2026-27\/\d{6}$/);
    expect(await counter("invoice")).toBe(invoicesBefore + 1);
    expect(await enrolments("t-a", C1.id)).toMatchObject([{ source: "purchase", orderId: p1.id }]);
    const mails = await queuedEmails(db, (e) => e.subject === `Order ${p1.orderNo} confirmed`);
    expect(mails).toHaveLength(1);
    const [line] = invoiceLines(p1.items, p1.billing.stateCode === p1.seller!.stateCode);
    expect(line.gst.igstPaise).toBe(0);
    expect(Math.abs(line.gst.cgstPaise - line.gst.sgstPaise)).toBeLessThanOrEqual(1);
    expect(line.gst.taxablePaise + line.gst.cgstPaise + line.gst.sgstPaise).toBe(C1.pricePaise);
    const pdf = await invoicePdf(db, viewer("t-a"), p1.id);
    expect(pdf.data.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.filename).toBe(`${p1.invoiceNo!.replaceAll("/", "-")}.pdf`);
  });

  it("P2 card failure then retry on the same order: one gateway order, one invoice", async () => {
    const order = await orders.createOrder(db, "t-a", { items: [{ type: "course", id: C2.id }], billing: billingIn("27") }, NOW);
    const first = await orders.startPayment(db, gw, "t-a", order.id, NOW);
    const { payment: declined } = gw.pay(first.providerOrderId, "failed");
    await orders.failPayment(db, gw.name, declined);
    const failed = await orders.orderFor(db, order.id);
    expect(failed).toMatchObject({ status: "pending" });
    expect(failed.failureReason).toMatch(/declined/);
    expect(await enrolments("t-a", C2.id)).toHaveLength(0);
    const again = await orders.startPayment(db, gw, "t-a", order.id, NOW);
    expect(again.providerOrderId).toBe(first.providerOrderId);
    const { payment, signature } = gw.pay(first.providerOrderId, "captured");
    const done = await orders.confirmFromBrowser(db, gw, "t-a", order.id, { providerOrderId: first.providerOrderId, providerPaymentId: payment.providerPaymentId, signature }, NOW);
    expect(done.status).toBe("paid");
    expect(done.failureReason).toBeUndefined();
    expect(done.invoiceNo).toBeTruthy();
  });

  it("two Pay presses at the same moment share one gateway order", async () => {
    const order = await orders.createOrder(db, "t-a", { items: [{ type: "course", id: C5.id }], billing: billingIn("27") }, NOW);
    const [a, b] = await Promise.all([orders.startPayment(db, gw, "t-a", order.id, NOW), orders.startPayment(db, gw, "t-a", order.id, NOW)]);
    expect(a.providerOrderId).toBe(b.providerOrderId);
    expect(await db.select().from(t.payments).where(eq(t.payments.orderId, order.id))).toHaveLength(1);
  });

  let p3: OrderDto;
  it("P3 UPI success by webhook for a buyer in another state: IGST only", async () => {
    const order = await orders.createOrder(db, "t-b", { items: [{ type: "course", id: C1.id }], billing: billingIn("29") }, NOW);
    const { providerOrderId } = await orders.startPayment(db, gw, "t-b", order.id, NOW);
    const { payment } = gw.pay(providerOrderId, "captured", { method: "upi" });
    const hook = gw.webhookFor(payment);
    expect(await orders.handleWebhook(db, gw, hook.body, hook.signature, hook.eventId, NOW)).toEqual({ ok: true });
    p3 = await orders.orderFor(db, order.id);
    expect(p3).toMatchObject({ status: "paid", method: "upi" });
    const [line] = invoiceLines(p3.items, p3.billing.stateCode === p3.seller!.stateCode);
    expect(line.gst).toMatchObject({ cgstPaise: 0, sgstPaise: 0 });
    expect(line.gst.taxablePaise + line.gst.igstPaise).toBe(C1.pricePaise);
  });

  it("P4 UPI failure: pending with an error and no access", async () => {
    const order = await orders.createOrder(db, "t-b", { items: [{ type: "course", id: C2.id }], billing: billingIn("29") }, NOW);
    const { providerOrderId } = await orders.startPayment(db, gw, "t-b", order.id, NOW);
    const hook = gw.webhookFor(gw.pay(providerOrderId, "failed", { method: "upi" }).payment);
    await orders.handleWebhook(db, gw, hook.body, hook.signature, hook.eventId, NOW);
    const after = await orders.orderFor(db, order.id);
    expect(after.status).toBe("pending");
    expect(after.failureReason).toBeTruthy();
    expect(await enrolments("t-b", C2.id)).toHaveLength(0);
  });

  it("P5 abandoned checkout expires after 30 minutes with no access and no email", async () => {
    const order = await orders.createOrder(db, "t-c", { items: [{ type: "course", id: C3.id }], billing: billingIn("27") }, NOW);
    await orders.startPayment(db, gw, "t-c", order.id, NOW);
    expect((await orders.sweepPendingOrders(db, gw, at(29))).expired).toBe(0);
    await orders.sweepPendingOrders(db, gw, at(31));
    expect((await orders.orderFor(db, order.id)).status).toBe("expired");
    expect(await enrolments("t-c", C3.id)).toHaveLength(0);
    expect(await queuedEmails(db, (e) => e.subject.includes(order.orderNo))).toHaveLength(0);
    await expect(orders.startPayment(db, gw, "t-c", order.id, at(32))).rejects.toMatchObject({ code: "not_payable" });
  });

  it("P6 a repeated webhook is logged once: still one enrolment and one invoice", async () => {
    const order = await orders.createOrder(db, "t-c", { items: [{ type: "course", id: C4.id }], billing: billingIn("27") }, NOW);
    const { providerOrderId } = await orders.startPayment(db, gw, "t-c", order.id, NOW);
    const { payment } = gw.pay(providerOrderId, "captured");
    const hook = gw.webhookFor(payment);
    await orders.handleWebhook(db, gw, hook.body, hook.signature, hook.eventId, NOW);
    const invoices = await counter("invoice");
    expect(await orders.handleWebhook(db, gw, hook.body, hook.signature, hook.eventId, NOW)).toEqual({ ok: true, duplicate: true });
    const other = gw.webhookFor(payment, "evt_order_paid"); // the same payment reported again under another event (order.paid after payment.captured)
    expect(await orders.handleWebhook(db, gw, other.body, other.signature, other.eventId, NOW)).toEqual({ ok: true });
    expect(await counter("invoice")).toBe(invoices);
    expect(await enrolments("t-c", C4.id)).toHaveLength(1);
    expect((await db.select().from(t.webhookEvents).where(eq(t.webhookEvents.id, `mock:${hook.eventId}`)))).toHaveLength(1);
    expect(await flaggedFor(order.id)).toHaveLength(0); // a repeat is not mistaken for a second payment
  });

  it("P7 a missed webhook is caught by the sweep, which reconciles with the gateway", async () => {
    const order = await orders.createOrder(db, "t-c", { items: [{ type: "course", id: C5.id }], billing: billingIn("27") }, NOW);
    const { providerOrderId } = await orders.startPayment(db, gw, "t-c", order.id, NOW);
    gw.pay(providerOrderId, "captured"); // paid at the gateway; neither webhook nor browser callback arrives
    await orders.sweepPendingOrders(db, gw, at(1)); // too fresh to ask the gateway yet
    expect((await orders.orderFor(db, order.id)).status).toBe("pending");
    expect((await orders.sweepPendingOrders(db, gw, at(3))).reconciled).toBeGreaterThanOrEqual(1);
    expect((await orders.orderFor(db, order.id)).status).toBe("paid");
    expect(await enrolments("t-c", C5.id)).toHaveLength(1);
  });

  it("P8 a forged webhook gets 400 and changes nothing", async () => {
    const order = await orders.createOrder(db, "t-d", { items: [{ type: "course", id: C1.id }], billing: billingIn("27") }, NOW);
    const live = mockProviders().payments;
    const { providerOrderId } = await orders.startPayment(db, live, "t-d", order.id, NOW);
    const body = JSON.stringify({ id: "evt_forged", type: "payment.captured", providerOrderId, providerPaymentId: "pay_forged", amountPaise: order.totalPaise });
    const res = await commerceHandlers.webhook(new Request("http://x/api/webhooks/razorpay", { method: "POST", headers: { "content-type": "application/json", "x-razorpay-signature": "0".repeat(64) }, body }));
    expect(res.status).toBe(400);
    expect((await orders.orderFor(db, order.id)).status).toBe("pending");
    expect(await db.select().from(t.webhookEvents).where(eq(t.webhookEvents.id, "mock:evt_forged"))).toHaveLength(0);
    const signed = await commerceHandlers.webhook(new Request("http://x/api/webhooks/razorpay", { method: "POST", headers: { "x-razorpay-signature": live.sign(body), "x-razorpay-event-id": "evt_real" }, body }));
    expect(signed.status).toBe(200); // a correctly signed event is trusted and processed
    expect((await orders.orderFor(db, order.id)).status).toBe("paid");
  });

  it("P9 a 100% coupon completes with no gateway and no invoice", async () => {
    const before = await counter("invoice");
    const order = await orders.createOrder(db, "t-e", { items: [{ type: "course", id: C1.id }], couponCode: "free100", billing: billingIn("27") }, NOW);
    expect(order).toMatchObject({ status: "paid", method: "free", totalPaise: 0, couponCode: "FREE100" });
    expect(order.invoiceNo).toBeUndefined();
    expect(await counter("invoice")).toBe(before);
    expect(await db.select().from(t.payments).where(eq(t.payments.orderId, order.id))).toHaveLength(0);
    expect(await enrolments("t-e", C1.id)).toMatchObject([{ source: "free" }]);
  });

  it("P10 a coupon used up meanwhile fails when the order is created, not after paying", async () => {
    expect((await orders.quoteFor(db, "t-e", [{ type: "course", id: C2.id }], "ONEUSE", NOW)).coupon).toEqual({ code: "ONEUSE" });
    const held = await orders.createOrder(db, "t-f", { items: [{ type: "course", id: C2.id }], couponCode: "ONEUSE", billing: billingIn("27") }, NOW);
    await expect(orders.createOrder(db, "t-e", { items: [{ type: "course", id: C2.id }], couponCode: "ONEUSE", billing: billingIn("27") }, NOW)).rejects.toMatchObject({ code: "coupon_exhausted" });
    const { providerOrderId } = await orders.startPayment(db, gw, "t-f", held.id, NOW);
    const { payment, signature } = gw.pay(providerOrderId, "captured");
    await orders.confirmFromBrowser(db, gw, "t-f", held.id, { providerOrderId, providerPaymentId: payment.providerPaymentId, signature }, NOW);
    await expect(orders.createOrder(db, "t-e", { items: [{ type: "course", id: C2.id }], couponCode: "ONEUSE", billing: billingIn("27") }, at(60))).rejects.toMatchObject({ code: "coupon_exhausted" });
    const [c] = await db.select().from(t.coupons).where(eq(t.coupons.code, "ONEUSE"));
    expect(c.used).toBe(1);
  });

  it("P11 invoice totals equal the price paid in both states", () => {
    for (const o of [p1, p3]) {
      const lines = invoiceLines(o.items, o.billing.stateCode === o.seller!.stateCode);
      expect(lines.reduce((s, l) => s + l.totalPaise, 0)).toBe(o.totalPaise);
      for (const l of lines) expect(l.gst.taxablePaise + l.gst.cgstPaise + l.gst.sgstPaise + l.gst.igstPaise).toBe(l.totalPaise);
    }
  });

  it("P12 the buyer's GSTIN is kept (upper case) for the invoice", async () => {
    const order = await orders.createOrder(db, "t-e", { items: [{ type: "course", id: C3.id }], billing: billingIn("27", { gstin: "27aaaaa0000a1z5" }) }, NOW);
    expect(order.billing.gstin).toBe("27AAAAA0000A1Z5");
    await expect(orders.createOrder(db, "t-e", { items: [{ type: "course", id: C3.id }], billing: billingIn("27", { gstin: "BAD" }) }, NOW)).rejects.toMatchObject({ code: "invalid_billing" });
  });

  it("P13 two payments for one order: one fulfilment, the second flagged for a manual refund", async () => {
    const order = await orders.createOrder(db, "t-f", { items: [{ type: "course", id: C3.id }], billing: billingIn("27") }, NOW);
    const { providerOrderId } = await orders.startPayment(db, gw, "t-f", order.id, NOW);
    const tab1 = gw.pay(providerOrderId, "captured");
    const tab2 = gw.pay(providerOrderId, "captured");
    await orders.confirmFromBrowser(db, gw, "t-f", order.id, { providerOrderId, providerPaymentId: tab1.payment.providerPaymentId, signature: tab1.signature }, NOW);
    expect(await orders.capturePayment(db, gw.name, tab2.payment, NOW)).toBe("extra_payment");
    expect(await enrolments("t-f", C3.id)).toHaveLength(1);
    const admin = await adminCommerce(db);
    expect(admin.flaggedPayments).toEqual(expect.arrayContaining([expect.objectContaining({ providerPaymentId: tab2.payment.providerPaymentId, status: "needs_refund", orderNo: order.orderNo })]));
  });

  it("P14 a forged browser callback grants nothing", async () => {
    const order = await orders.createOrder(db, "t-g", { items: [{ type: "course", id: C1.id }], billing: billingIn("27") }, NOW);
    const { providerOrderId } = await orders.startPayment(db, gw, "t-g", order.id, NOW);
    await expect(orders.confirmFromBrowser(db, gw, "t-g", order.id, { providerOrderId, providerPaymentId: "pay_madeup", signature: "f".repeat(64) }, NOW)).rejects.toMatchObject({ code: "bad_signature", status: 400 });
    // A real signature for a payment that was never captured still gives nothing.
    await expect(orders.confirmFromBrowser(db, gw, "t-g", order.id, { providerOrderId, providerPaymentId: "pay_madeup", signature: gw.checkoutSignature(providerOrderId, "pay_madeup") }, NOW)).resolves.toMatchObject({ status: "pending" });
    // Another order's gateway id is refused.
    const other = await orders.createOrder(db, "t-g", { items: [{ type: "course", id: C2.id }], billing: billingIn("27") }, NOW);
    await expect(orders.confirmFromBrowser(db, gw, "t-g", other.id, { providerOrderId, providerPaymentId: "pay_x", signature: gw.checkoutSignature(providerOrderId, "pay_x") }, NOW)).rejects.toMatchObject({ code: "bad_payment" });
    expect(await enrolments("t-g", C1.id)).toHaveLength(0);
  });

  it("P15 a bundle gives every course in it, on one invoice line", async () => {
    const order = await buy("t-g", [{ type: "bundle", id: bundle.id }]);
    expect(order.status).toBe("paid");
    expect(order.items).toMatchObject([{ type: "bundle", id: bundle.id }]);
    for (const courseId of bundle.courseIds) expect(await enrolments("t-g", courseId)).toMatchObject([{ source: "bundle", orderId: order.id }]);
  });

  it("P16 a course already owned is left out and cannot be charged", async () => {
    const q = await orders.quoteFor(db, "t-a", [{ type: "course", id: C1.id }], undefined, NOW);
    expect(q.lines).toHaveLength(0);
    expect(q.notices[0]).toMatch(/already own/);
    await expect(orders.createOrder(db, "t-a", { items: [{ type: "course", id: C1.id }], billing: billingIn("27") }, NOW)).rejects.toMatchObject({ code: "empty_cart" });
  });
});

describe("no double fulfilment", () => {
  it("webhook, browser callback and sweep for the same payment fulfil once", async () => {
    const order = await orders.createOrder(db, "t-d", { items: [{ type: "course", id: C6.id }], billing: billingIn("27") }, NOW);
    const { providerOrderId } = await orders.startPayment(db, gw, "t-d", order.id, NOW);
    const { payment, signature } = gw.pay(providerOrderId, "captured");
    const hook = gw.webhookFor(payment);
    const invoices = await counter("invoice");
    await Promise.all([
      orders.handleWebhook(db, gw, hook.body, hook.signature, hook.eventId, NOW),
      orders.confirmFromBrowser(db, gw, "t-d", order.id, { providerOrderId, providerPaymentId: payment.providerPaymentId, signature }, NOW),
      orders.reconcile(db, gw, order.id, NOW),
      orders.capturePayment(db, gw.name, payment, NOW),
    ]);
    expect(await counter("invoice")).toBe(invoices + 1);
    expect(await enrolments("t-d", C6.id)).toHaveLength(1);
    const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(t.notifications).where(and(eq(t.notifications.userId, "t-d"), sql`${t.notifications.body} like ${`%${order.orderNo}%`}`));
    expect(n.n).toBe(1);
    expect(await flaggedFor(order.id)).toHaveLength(0);
  });

  it("fulfilment itself refuses an order that is already paid", async () => {
    const order = (await myCommerce(db, "t-d", NOW)).orders.find((o) => o.status === "paid" && o.totalPaise > 0)!;
    const invoices = await counter("invoice");
    expect(await db.transaction((tx) => fulfil(tx, order.id, { method: "card" }, NOW))).toBeNull();
    expect(await counter("invoice")).toBe(invoices);
  });

  it("never fulfils a payment of the wrong amount", async () => {
    const order = await orders.createOrder(db, "t-d", { items: [{ type: "course", id: C2.id }], billing: billingIn("27") }, NOW);
    const { providerOrderId } = await orders.startPayment(db, gw, "t-d", order.id, NOW);
    const { payment } = gw.pay(providerOrderId, "captured", { amountPaise: 100 });
    expect(await orders.capturePayment(db, gw.name, payment, NOW)).toBe("amount_mismatch");
    expect((await orders.orderFor(db, order.id)).status).toBe("pending");
  });

  it("takes invoice numbers one after another with no gaps; credit notes have their own series", async () => {
    const numbers = (await db.select({ no: t.orders.invoiceNo }).from(t.orders).where(and(sql`${t.orders.invoiceNo} is not null`, inArray(t.orders.userId, learners)))).map((r) => Number(r.no!.split("/").at(-1))).sort((a, b) => a - b);
    expect(numbers).toEqual(numbers.map((_, i) => numbers[0] + i));
  });
});

describe("access to orders and documents", () => {
  it("another learner cannot see, pay, refund or download someone else's order", async () => {
    const theirs = (await myCommerce(db, "t-a", NOW)).orders.find((o) => o.status === "paid")!;
    await expect(orders.orderFor(db, theirs.id, "t-b")).rejects.toMatchObject({ status: 404 });
    await expect(orders.startPayment(db, gw, "t-b", theirs.id, NOW)).rejects.toMatchObject({ status: 404 });
    await expect(refunds.requestRefund(db, "t-b", theirs.id, { reason: "I would like my money back." }, NOW)).rejects.toMatchObject({ status: 404 });
    await expect(invoicePdf(db, viewer("t-b"), theirs.id)).rejects.toMatchObject({ status: 404 });
    expect((await invoicePdf(db, financeViewer, theirs.id)).data.length).toBeGreaterThan(500);
  });

  it("finance routes refuse a learner and need a login", async () => {
    const s = await createSession(db, "t-a", {}, new Date());
    const asLearner = await commerceHandlers.admin(new Request("http://x/api/admin/commerce", { headers: { cookie: `sc_session=${s.token}` } }));
    expect(asLearner.status).toBe(403);
    expect((await commerceHandlers.admin(new Request("http://x/api/admin/commerce"))).status).toBe(401);
    const f = await createSession(db, FINANCE, {}, new Date());
    const asFinance = await commerceHandlers.admin(new Request("http://x/api/admin/commerce", { headers: { cookie: `sc_session=${f.token}` } }));
    expect(asFinance.status).toBe(200);
  });

  it("an unverified email cannot buy", async () => {
    await expect(orders.createOrder(db, "t-unverified", { items: [{ type: "course", id: C1.id }], billing: billingIn("27") }, NOW)).rejects.toMatchObject({ code: "email_unverified" });
  });

  it("quotes hide coupon details and work without a login", async () => {
    const q = await orders.quoteFor(db, null, [{ type: "course", id: C1.id }, { type: "course", id: "no-such-course" }], "SCHOLAR500", NOW);
    expect(q.lines).toHaveLength(1);
    expect(JSON.stringify(q)).not.toMatch(/usageLimit|perUserLimit|"used"/);
  });
});

describe("refunds and credit notes", () => {
  it("a learner asks, finance approves: credit note, access taken back, money returned once through the gateway", async () => {
    const order = await buy("t-e", [{ type: "course", id: C4.id }]);
    const refund = await refunds.requestRefund(db, "t-e", order.id, { reason: "The course is not what I expected." }, at(60));
    expect(refund).toMatchObject({ status: "requested", amountPaise: C4.pricePaise, itemIds: [`course:${C4.id}`] });
    await expect(refunds.requestRefund(db, "t-e", order.id, { reason: "Asking a second time for this." }, at(61))).rejects.toMatchObject({ code: "not_eligible" });
    const approved = await refunds.decideRefund(db, FINANCE, refund.id, true, undefined, at(120));
    expect(approved.creditNoteNo).toMatch(/^SC\/CN\/2026-27\/\d{6}$/);
    expect(await orders.orderFor(db, order.id)).toMatchObject({ status: "refunded", refundedPaise: C4.pricePaise });
    expect(await enrolments("t-e", C4.id)).toHaveLength(0);
    await expect(refunds.decideRefund(db, FINANCE, refund.id, true, undefined, at(121))).rejects.toMatchObject({ code: "not_pending" });

    await refunds.pushRefundToGateway(db, gw, refund.id);
    await refunds.pushRefundToGateway(db, gw, refund.id);
    expect(gw.refunds.filter((r) => r.providerPaymentId === order.paymentRef)).toHaveLength(1);
    const [row] = await db.select().from(t.refunds).where(eq(t.refunds.id, refund.id));
    expect(row).toMatchObject({ gatewayStatus: "processed" });
    expect(row.providerRefundId).toMatch(/^rfnd_/);

    const pdf = await creditNotePdf(db, viewer("t-e"), refund.id);
    expect(pdf.data.subarray(0, 5).toString()).toBe("%PDF-");
    await expect(creditNotePdf(db, viewer("t-a"), refund.id)).rejects.toMatchObject({ status: 404 });
    const audit = await db.select().from(t.auditLog).where(and(eq(t.auditLog.action, "refund.approved"), eq(t.auditLog.entity, `Refund ${refund.id}`)));
    expect(audit).toHaveLength(1);
  });

  it("a rejection needs a reason; the policy window is checked on the server", async () => {
    const order = await buy("t-f", [{ type: "course", id: C5.id }]);
    const refund = await refunds.requestRefund(db, "t-f", order.id, { reason: "Changed my mind about it." }, at(10));
    await expect(refunds.decideRefund(db, FINANCE, refund.id, false, "no", at(20))).rejects.toMatchObject({ code: "note" });
    expect(await refunds.decideRefund(db, FINANCE, refund.id, false, "Over 20% of the course was completed.", at(20))).toMatchObject({ status: "rejected" });
    const late = await buy("t-f", [{ type: "course", id: C6.id }]);
    await expect(refunds.requestRefund(db, "t-f", late.id, { reason: "Too late to ask for this now." }, at(8 * 24 * 60))).rejects.toMatchObject({ code: "not_eligible" });
  });

  it("the refund.processed webhook marks the gateway refund done", async () => {
    const [r] = await db.select().from(t.refunds).where(sql`${t.refunds.providerRefundId} is not null`).limit(1);
    await db.update(t.refunds).set({ gatewayStatus: "pending" }).where(eq(t.refunds.id, r.id));
    const body = JSON.stringify({ id: "evt_refund_1", type: "refund.processed", providerPaymentId: "x", providerRefundId: r.providerRefundId, amountPaise: r.amountPaise });
    await orders.handleWebhook(db, gw, body, gw.sign(body), null, NOW);
    expect((await db.select().from(t.refunds).where(eq(t.refunds.id, r.id)))[0].gatewayStatus).toBe("processed");
  });
});

describe("memberships", () => {
  const pro = state.plans.find((p) => p.code === "pro")!;
  const published = state.courses.filter((c) => c.status === "published");
  beforeAll(async () => {
    // Keep the seeded members out of the way of these dates.
    await db.update(t.subscriptions).set({ currentPeriodEnd: new Date("2031-01-01") }).where(inArray(t.subscriptions.userId, ["u-rajesh", "u-premium"]));
  });

  it("buying a membership opens every published course until the period end", async () => {
    const order = await buy("t-b", [{ type: "membership", id: pro.id, billing: "monthly" }]);
    expect(order.status).toBe("paid");
    const [sub] = await db.select().from(t.subscriptions).where(eq(t.subscriptions.userId, "t-b"));
    expect(sub).toMatchObject({ status: "active", planId: pro.id, cancelAtPeriodEnd: false });
    expect(sub.currentPeriodEnd.toISOString()).toBe("2026-12-28T10:00:00.000Z");
    const mine = await enrolments("t-b");
    expect(mine.filter((e) => e.source === "membership").length).toBe(published.length - 1); // C1 is owned by purchase
    await expect(orders.createOrder(db, "t-b", { items: [{ type: "membership", id: pro.id, billing: "monthly" }], billing: billingIn("29") }, NOW)).rejects.toMatchObject({ code: "already_member" });
  });

  it("auto-renewal: a renewal order and 3 days of grace, then paying restores with no gap", async () => {
    const end = new Date("2026-12-28T10:00:00.000Z");
    expect(await membership.renewMemberships(db, new Date(end.getTime() - 60_000))).toMatchObject({ renewalOrders: 0 });
    expect(await membership.renewMemberships(db, new Date(end.getTime() + 60_000))).toMatchObject({ renewalOrders: 1 });
    expect(await membership.renewMemberships(db, new Date(end.getTime() + 120_000))).toMatchObject({ renewalOrders: 0 }); // runs twice, acts once
    const [sub] = await db.select().from(t.subscriptions).where(eq(t.subscriptions.userId, "t-b"));
    expect(sub.status).toBe("past_due");
    const renewal = (await myCommerce(db, "t-b", end)).orders.find((o) => o.kind === "renewal")!;
    expect(renewal).toMatchObject({ status: "pending", totalPaise: pro.monthlyPaise });
    const inGrace = new Date(end.getTime() + 2 * 86400e3);
    const course = published.find((c) => c.id !== C1.id)!;
    await expect(learning.requireEnrolment(db, "t-b", course.id, inGrace)).resolves.toBeTruthy();

    const { providerOrderId } = await orders.startPayment(db, gw, "t-b", renewal.id, inGrace);
    const { payment, signature } = gw.pay(providerOrderId, "captured");
    await orders.confirmFromBrowser(db, gw, "t-b", renewal.id, { providerOrderId, providerPaymentId: payment.providerPaymentId, signature }, inGrace);
    const [renewed] = await db.select().from(t.subscriptions).where(eq(t.subscriptions.userId, "t-b"));
    expect(renewed.status).toBe("active");
    expect(renewed.currentPeriodEnd.toISOString()).toBe("2027-01-28T10:00:00.000Z");
    await expect(learning.requireEnrolment(db, "t-b", course.id, new Date("2027-01-20"))).resolves.toBeTruthy();
  });

  it("without payment the membership expires after the grace period; courses lock and progress stays", async () => {
    await buy("t-c", [{ type: "membership", id: pro.id, billing: "monthly" }]);
    const course = published.find((c) => c.pricePaise > 0 && !c.sequential && !c.sections[0].lessons[0].dripDays && ![C1, C2, C3, C4, C5, C6].some((x) => x.id === c.id))!;
    const lesson = course.sections[0].lessons[0];
    await learning.saveProgress(db, "t-c", lesson.id, 5, NOW);
    const end = new Date("2026-12-28T10:00:00.000Z");
    await membership.renewMemberships(db, new Date(end.getTime() + 1000));
    const lapsed = new Date(end.getTime() + 3 * 86400e3 + 1000);
    expect(await membership.renewMemberships(db, lapsed)).toMatchObject({ expired: 1 });
    await expect(learning.requireEnrolment(db, "t-c", course.id, lapsed)).rejects.toMatchObject({ code: "no_access" });
    expect(await db.select().from(t.lessonProgress).where(and(eq(t.lessonProgress.userId, "t-c"), eq(t.lessonProgress.lessonId, lesson.id)))).toHaveLength(1);
    await orders.sweepPendingOrders(db, gw, lapsed);
    expect((await myCommerce(db, "t-c", lapsed)).orders.find((o) => o.kind === "renewal")?.status).toBe("expired");
    // Rejoining later starts a new period from that day and opens the courses again.
    const back = new Date("2027-02-01T00:00:00.000Z");
    await buy("t-c", [{ type: "membership", id: pro.id, billing: "monthly" }], { when: back });
    await expect(learning.requireEnrolment(db, "t-c", course.id, back)).resolves.toBeTruthy();
  });

  it("cancelling renewal ends the membership at the period end, with no renewal order", async () => {
    await buy("t-g", [{ type: "membership", id: pro.id, billing: "annual" }]);
    expect((await membership.setAutoRenew(db, "t-g", false)).cancelAtPeriodEnd).toBe(true);
    const end = new Date("2027-11-28T10:00:00.000Z");
    await membership.renewMemberships(db, new Date(end.getTime() + 1000));
    expect((await db.select().from(t.subscriptions).where(eq(t.subscriptions.userId, "t-g")))[0].status).toBe("expired");
    expect((await myCommerce(db, "t-g", end)).orders.filter((o) => o.kind === "renewal")).toHaveLength(0);
  });

  it("the renewal and expiry sweeps run as scheduled jobs", async () => {
    const clock = fixedClock("2030-01-01T00:00:00.000Z");
    const providers = { clock, email: new MockEmail(), messages: new MockMessages(), payments: gw, files: dbFileStore(db), google: new MockGoogle() } as Providers;
    await db.update(t.schedules).set({ nextRunAt: new Date("2029-12-31") });
    const summary = await runJobs(db, jobHandlers, providers, 1000);
    expect(summary.failed).toBe(0);
    const kinds = (await db.select({ kind: t.jobs.kind, status: t.jobs.status }).from(t.jobs).where(sql`${t.jobs.kind} in ('orders.expire', 'memberships.renew')`));
    expect(kinds.map((k) => k.kind).sort()).toEqual(expect.arrayContaining(["memberships.renew", "orders.expire"]));
    expect(kinds.every((k) => k.status === "done")).toBe(true);
  });
});

describe("free courses, offline payments and certificates", () => {
  it("a free course enrols at once with a zero order and no invoice", async () => {
    await learning.enrolFree(db, "t-d", free.id, NOW);
    await learning.enrolFree(db, "t-d", free.id, NOW);
    const zero = (await myCommerce(db, "t-d", NOW)).orders.filter((o) => o.items.some((i) => i.id === free.id));
    expect(zero).toHaveLength(1);
    expect(zero[0]).toMatchObject({ status: "paid", totalPaise: 0, method: "free", kind: "free" });
    expect(zero[0].invoiceNo).toBeUndefined();
  });

  it("finance records a bank transfer: paid order with an invoice, access, and an audit entry", async () => {
    const order = await orders.recordOfflinePayment(db, FINANCE, { email: "T-H@example.in", items: [{ type: "course", id: C2.id }], amountPaise: 150000, reference: "NEFT-123456" }, NOW);
    expect(order).toMatchObject({ status: "paid", method: "offline", paymentRef: "NEFT-123456", totalPaise: 150000, kind: "offline" });
    expect(order.invoiceNo).toBeTruthy();
    expect(await enrolments("t-h", C2.id)).toHaveLength(1);
    expect(await db.select().from(t.auditLog).where(eq(t.auditLog.entity, `Order ${order.orderNo}`))).toHaveLength(1);
    await expect(orders.recordOfflinePayment(db, FINANCE, { email: "t-h@example.in", items: [{ type: "course", id: C2.id }], amountPaise: 1, reference: "again" }, NOW)).rejects.toMatchObject({ code: "owned" });
  });

  it("finance can reconcile only with the gateway's word", async () => {
    const order = await orders.createOrder(db, "t-e", { items: [{ type: "course", id: C6.id }], billing: billingIn("27") }, NOW);
    await orders.startPayment(db, gw, "t-e", order.id, NOW);
    await expect(orders.adminReconcile(db, gw, FINANCE, order.id, NOW)).rejects.toMatchObject({ code: "not_paid" });
    const [p] = await db.select().from(t.payments).where(and(eq(t.payments.orderId, order.id), eq(t.payments.status, "created")));
    gw.pay(p.providerOrderId!, "captured");
    expect(await orders.adminReconcile(db, gw, FINANCE, order.id, NOW)).toMatchObject({ status: "paid" });
  });

  it("the certificate PDF is for its holder only", async () => {
    const cert = state.certificates.find((c) => c.status === "valid")!;
    const pdf = await certificatePdf(db, cert.userId, cert.id, "https://shodhcoach.com");
    expect(pdf.data.subarray(0, 5).toString()).toBe("%PDF-");
    await expect(certificatePdf(db, "t-a", cert.id, "https://shodhcoach.com")).rejects.toMatchObject({ status: 404 });
  });
});

describe("over HTTP, through the route files", () => {
  const call = async (mod: Record<string, unknown>, method: string, path: string, opts: { session?: { token: string; csrfToken: string }; body?: unknown; csrf?: boolean; params?: Record<string, string> } = {}) => {
    const headers: Record<string, string> = { host: "app.test", origin: "http://app.test" };
    if (opts.session) headers.cookie = `sc_session=${opts.session.token}`;
    if (opts.session && opts.csrf !== false) headers["x-csrf-token"] = opts.session.csrfToken;
    if (opts.body !== undefined) headers["content-type"] = "application/json";
    const handler = mod[method] as (req: Request, ctx?: { params: Record<string, string> }) => Promise<Response>;
    return handler(new Request(`http://app.test${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }), { params: opts.params ?? {} });
  };

  it("checks out, pays in the development window, confirms, and downloads the invoice", async () => {
    const [quoteRoute, ordersRoute, devPay, verify, invoice, mine, refundsRoute] = await Promise.all([
      import("~/app/api/checkout/quote/route"), import("~/app/api/checkout/orders/route"), import("~/app/api/dev/payments/[id]/route"),
      import("~/app/api/orders/[id]/verify/route"), import("~/app/api/orders/[id]/invoice/route"), import("~/app/api/me/commerce/route"), import("~/app/api/orders/[id]/refunds/route"),
    ]);
    const session = await createSession(db, "t-h", {}, new Date());
    const items = [{ type: "course", id: C5.id }];

    const q = await (await call(quoteRoute, "POST", "/api/checkout/quote", { body: { items, couponCode: "SCHOLAR500" } })).json();
    expect(q.quote).toMatchObject({ totalPaise: C5.pricePaise - 50000, coupon: { code: "SCHOLAR500" } });

    expect((await call(ordersRoute, "POST", "/api/checkout/orders", { session, csrf: false, body: { items, billing: billingIn("27") } })).status).toBe(403);
    const created = await call(ordersRoute, "POST", "/api/checkout/orders", { session, body: { items, couponCode: "SCHOLAR500", billing: billingIn("27") } });
    expect(created.status).toBe(200);
    const { order } = await created.json();
    expect(order).toMatchObject({ status: "pending", totalPaise: C5.pricePaise - 50000 });

    const paid = await (await call(devPay, "POST", `/api/dev/payments/${order.id}`, { session, body: { outcome: "success", method: "upi" }, params: { id: order.id } })).json();
    expect(paid.confirm.signature).toBeTruthy();
    const confirmed = await (await call(verify, "POST", `/api/orders/${order.id}/verify`, { session, body: paid.confirm, params: { id: order.id } })).json();
    expect(confirmed.order).toMatchObject({ status: "paid", method: "upi" });

    const pdf = await call(invoice, "GET", `/api/orders/${order.id}/invoice`, { session, params: { id: order.id } });
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(pdf.headers.get("content-disposition")).toMatch(/^attachment; filename\*=UTF-8''SC-2026-27-\d{6}\.pdf$/);
    expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");

    const slice = await (await call(mine, "GET", "/api/me/commerce", { session })).json();
    expect(slice.orders.map((o: { id: string }) => o.id)).toContain(order.id);
    expect(slice.refundChecks[order.id].refundablePaise).toBe(order.totalPaise);
    expect(slice.settings.tax.stateCode).toBe("27");

    const other = await createSession(db, "t-a", {}, new Date());
    expect((await call(invoice, "GET", `/api/orders/${order.id}/invoice`, { session: other, params: { id: order.id } })).status).toBe(404);
    expect((await call(refundsRoute, "POST", `/api/orders/${order.id}/refunds`, { session: other, body: { reason: "Not mine but asking anyway." }, params: { id: order.id } })).status).toBe(404);
  });

  it("the pending outcome is found by Check payment status", async () => {
    const [ordersRoute, devPay, refresh] = await Promise.all([import("~/app/api/checkout/orders/route"), import("~/app/api/dev/payments/[id]/route"), import("~/app/api/orders/[id]/refresh/route")]);
    const session = await createSession(db, "t-h", {}, new Date());
    const { order } = await (await call(ordersRoute, "POST", "/api/checkout/orders", { session, body: { items: [{ type: "course", id: C6.id }], billing: billingIn("27") } })).json();
    const pending = await (await call(devPay, "POST", `/api/dev/payments/${order.id}`, { session, body: { outcome: "pending", method: "netbanking" }, params: { id: order.id } })).json();
    expect(pending.order.status).toBe("pending");
    expect(pending.order.paymentRef).toMatch(/^pay_/);
    const after = await (await call(refresh, "POST", `/api/orders/${order.id}/refresh`, { session, params: { id: order.id } })).json();
    expect(after.order.status).toBe("paid");
  });
});

describe("fixes from review", () => {
  it("a course-only or free session cannot be bought as a ticket, so checkout never seats someone the session refuses", async () => {
    const startsAt = at(3 * 24 * 60);
    const [courseOnly] = await db.insert(t.liveSessions).values({ slug: "course-only-b7", title: "Course only", type: "live_class", startsAt, durationMin: 60, access: "course", courseId: C1.id }).returning();
    const [paidSession] = await db.insert(t.liveSessions).values({ slug: "paid-b7", title: "Paid clinic", type: "clinic", startsAt, durationMin: 60, access: "paid", pricePaise: 49_900 }).returning();
    await expect(buy("t-j", [{ type: "session", id: courseOnly.id }])).rejects.toMatchObject({ code: "empty_cart" });
    expect(await db.select().from(t.sessionRegistrations).where(and(eq(t.sessionRegistrations.sessionId, courseOnly.id), eq(t.sessionRegistrations.userId, "t-j")))).toHaveLength(0);
    // A paid session whose access was changed after the order still gives no seat; the payment is flagged instead.
    const order = await orders.createOrder(db, "t-j", { items: [{ type: "session", id: paidSession.id }], billing: billingIn("27") }, NOW);
    await db.update(t.liveSessions).set({ access: "course", courseId: C1.id }).where(eq(t.liveSessions.id, paidSession.id));
    const { providerOrderId } = await orders.startPayment(db, gw, "t-j", order.id, NOW);
    const { payment, signature } = gw.pay(providerOrderId, "captured", { method: "card" });
    await orders.confirmFromBrowser(db, gw, "t-j", order.id, { providerOrderId, providerPaymentId: payment.providerPaymentId, signature }, NOW);
    expect(await db.select().from(t.sessionRegistrations).where(eq(t.sessionRegistrations.sessionId, paidSession.id))).toHaveLength(0);
    expect(await flaggedFor(order.id)).toHaveLength(1);
  });
  it("buying a course again after its access ran out opens a new enrolment", async () => {
    const course = state.courses.find((c) => c.status === "published" && c.pricePaise > 0 && c.accessDays)!;
    const first = await buy("t-i", [{ type: "course", id: course.id }]);
    const later = new Date(NOW.getTime() + (course.accessDays! + 35) * 86400e3);
    await expect(learning.requireEnrolment(db, "t-i", course.id, later)).rejects.toMatchObject({ code: "no_access" });
    const again = await buy("t-i", [{ type: "course", id: course.id }], { when: later });
    expect(again.status).toBe("paid");
    expect(again.id).not.toBe(first.id);
    await expect(learning.requireEnrolment(db, "t-i", course.id, later)).resolves.toMatchObject({ orderId: again.id });
    expect(await flaggedFor(again.id)).toHaveLength(0);
  });

  it("a buyer's own unpaid orders hold a coupon too, so its limits cannot be passed with several orders", async () => {
    await orders.createOrder(db, "t-j", { items: [{ type: "course", id: C1.id }], couponCode: "LIMIT1", billing: billingIn("27") }, NOW);
    await expect(orders.createOrder(db, "t-j", { items: [{ type: "course", id: C3.id }], couponCode: "LIMIT1", billing: billingIn("27") }, NOW)).rejects.toMatchObject({ code: "coupon_exhausted" });
    await orders.createOrder(db, "t-j", { items: [{ type: "course", id: C4.id }], couponCode: "PERUSER1", billing: billingIn("27") }, NOW);
    await expect(orders.createOrder(db, "t-j", { items: [{ type: "course", id: C5.id }], couponCode: "PERUSER1", billing: billingIn("27") }, NOW)).rejects.toMatchObject({ code: "coupon_user_limit" });
    // Retrying the same items replaces the older order, so the coupon is still usable for them.
    await expect(orders.createOrder(db, "t-j", { items: [{ type: "course", id: C4.id }], couponCode: "PERUSER1", billing: billingIn("27") }, NOW)).resolves.toMatchObject({ couponCode: "PERUSER1" });
  });

  it("a replaced order and its replacement both paid: the second payment is flagged for a refund", async () => {
    const a = await orders.createOrder(db, "t-i", { items: [{ type: "course", id: C6.id }], billing: billingIn("27") }, NOW);
    const ga = await orders.startPayment(db, gw, "t-i", a.id, NOW);
    const b = await orders.createOrder(db, "t-i", { items: [{ type: "course", id: C6.id }], billing: billingIn("27") }, NOW);
    expect((await orders.orderFor(db, a.id)).status).toBe("expired");
    const gb = await orders.startPayment(db, gw, "t-i", b.id, NOW);
    await orders.capturePayment(db, gw.name, gw.pay(ga.providerOrderId, "captured").payment, NOW);
    await orders.capturePayment(db, gw.name, gw.pay(gb.providerOrderId, "captured").payment, NOW);
    expect(await enrolments("t-i", C6.id)).toHaveLength(1);
    expect(await flaggedFor(b.id)).toMatchObject([{ status: "needs_refund" }]);
    // Finance refunds it in the gateway's dashboard and marks it here: it leaves the list, with an audit entry.
    const [flagged] = await flaggedFor(b.id);
    await expect(orders.resolveFlaggedPayment(db, FINANCE, flagged.id, " ")).rejects.toMatchObject({ code: "note_required" });
    await orders.resolveFlaggedPayment(db, FINANCE, flagged.id, "Refunded in Razorpay, rfnd_123");
    expect(await flaggedFor(b.id)).toHaveLength(0);
    await expect(orders.resolveFlaggedPayment(db, FINANCE, flagged.id, "again")).rejects.toMatchObject({ status: 404 });
    expect(await db.select().from(t.auditLog).where(eq(t.auditLog.entity, `payment:${flagged.id}`))).toMatchObject([{ action: "payment.refunded_manually", actorId: FINANCE }]);
  });

  it("in production the mock gateway cannot confirm anything", async () => {
    const off = paymentProvider({ ...loadEnv(), NODE_ENV: "production", PAYMENT_PROVIDER: "mock" });
    const body = JSON.stringify({ id: "evt_prod", type: "payment.captured", providerOrderId: "o", providerPaymentId: "p", amountPaise: 1 });
    expect(off.verifyWebhook(body, new MockPayments().sign(body))).toBe(false);
    expect(off.verifyCheckout({ providerOrderId: "o", providerPaymentId: "p", signature: new MockPayments().checkoutSignature("o", "p") })).toBe(false);
    await expect(off.createOrder({ amountPaise: 100, receipt: "r" })).rejects.toMatchObject({ code: "payments_unavailable", status: 503 });
  });

  it("two refund requests at once make one refund; a second approval for the same item is refused", async () => {
    const order = await buy("t-j", [{ type: "course", id: C2.id }]);
    const results = await Promise.allSettled([1, 2].map(() => refunds.requestRefund(db, "t-j", order.id, { reason: "Clicked the button twice by mistake." }, at(5))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const [dup] = await db.insert(t.refunds).values({ orderId: order.id, userId: "t-j", itemIds: [`course:${C2.id}`], amountPaise: order.totalPaise, reason: "A duplicate row", status: "requested" }).returning();
    const first = (results.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<{ id: string }>).value;
    await refunds.decideRefund(db, FINANCE, first.id, true, undefined, at(10));
    await expect(refunds.decideRefund(db, FINANCE, dup.id, true, undefined, at(11))).rejects.toMatchObject({ code: "already_refunded" });
    expect((await orders.orderFor(db, order.id)).refundedPaise).toBe(order.totalPaise);
  });

  it("a gateway refund whose reply was lost is found, not sent again", async () => {
    const order = await buy("t-i", [{ type: "course", id: C5.id }]);
    const refund = await refunds.requestRefund(db, "t-i", order.id, { reason: "Not the right level for me." }, at(5));
    await refunds.decideRefund(db, FINANCE, refund.id, true, undefined, at(6));
    gw.loseNextRefundReply = 1;
    await expect(refunds.pushRefundToGateway(db, gw, refund.id)).rejects.toThrow(/timed out/);
    await refunds.pushRefundToGateway(db, gw, refund.id);
    expect(gw.refunds.filter((r) => r.providerPaymentId === order.paymentRef)).toHaveLength(1);
    expect((await db.select().from(t.refunds).where(eq(t.refunds.id, refund.id)))[0]).toMatchObject({ gatewayStatus: "processed" });
  });
});

describe("seller not registered for GST (no GSTIN in settings)", () => {
  it("charges no GST and issues a bill of supply; invoices issued while registered stay tax invoices", async () => {
    const { siteSettings } = await import("./state");
    const before = await siteSettings(db);
    const saveTax = (tax: typeof before.tax) => db.insert(t.appSettings).values({ key: "settings", value: { ...before, tax } }).onConflictDoUpdate({ target: t.appSettings.key, set: { value: { ...before, tax } } });
    const [earlier] = await db.select({ id: t.orders.id }).from(t.orders).where(sql`${t.orders.invoiceNo} is not null and ${t.orders.seller}->>'gstin' <> ''`).limit(1);
    await db.insert(t.users).values({ id: "t-k", email: "t-k@example.in", fullName: "Learner t-k", emailVerified: true, onboarded: true, policiesAccepted: true });
    await saveTax({ ...before.tax, gstin: "" });
    try {
      const order = await buy("t-k", [{ type: "course", id: C6.id }, { type: "membership", id: "p-pro", billing: "monthly" }]);
      expect(order.status).toBe("paid");
      expect(order.totalPaise).toBe(C6.pricePaise + state.plans.find((p) => p.id === "p-pro")!.monthlyPaise); // the price does not change
      expect(order.items.every((i) => i.gstRateBp === 0)).toBe(true);
      expect(order.seller?.gstin).toBe("");
      for (const line of invoiceLines(order.items, true)) expect(line.gst).toEqual({ taxablePaise: line.totalPaise, cgstPaise: 0, sgstPaise: 0, igstPaise: 0 });
      const pdf = await invoicePdf(db, viewer("t-k"), order.id);
      expect((await PDFDocument.load(pdf.data)).getTitle()).toBe(`Bill of supply ${order.invoiceNo}`);
      const old = await invoicePdf(db, financeViewer, earlier.id);
      expect((await PDFDocument.load(old.data)).getTitle()).toMatch(/^Tax invoice /);
    } finally {
      await saveTax(before.tax);
    }
  });
});

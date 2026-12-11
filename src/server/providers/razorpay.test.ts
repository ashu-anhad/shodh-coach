import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import { RazorpayPayments } from "./razorpay";

const calls: { url: string; init: RequestInit }[] = [];
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const fakeFetch = (async (url: string, init: RequestInit) => {
  calls.push({ url, init });
  if (url.endsWith("/orders")) return reply(200, { id: "order_abc" });
  if (url.endsWith("/orders/order_abc/payments")) return reply(200, { items: [{ id: "pay_1", order_id: "order_abc", status: "captured", amount: 49900, method: "upi" }] });
  if (url.endsWith("/payments/pay_404")) return reply(400, { error: { description: "The id provided does not exist" } });
  if (url.endsWith("/payments/pay_1")) return reply(200, { id: "pay_1", order_id: "order_abc", status: "failed", amount: 49900, method: "card", error_description: "Card declined" });
  if (url.endsWith("/payments/pay_1/refund")) return reply(200, { id: "rfnd_1", status: "processed" });
  if (url.endsWith("/payments/pay_1/refunds")) return reply(200, { items: [{ id: "rfnd_1", amount: 49900, receipt: "SC/CN/2026-27/000001", status: "processed" }] });
  return reply(500, { error: { description: "boom" } });
}) as unknown as typeof fetch;

const rzp = new RazorpayPayments({ keyId: "rzp_test_key", keySecret: "key-secret", webhookSecret: "hook-secret", fetch: fakeFetch });
const hmac = (secret: string, data: string) => createHmac("sha256", secret).update(data).digest("hex");

describe("Razorpay provider", () => {
  it("checks the checkout signature as order_id|payment_id with the key secret", () => {
    const signature = hmac("key-secret", "order_abc|pay_1");
    expect(rzp.verifyCheckout({ providerOrderId: "order_abc", providerPaymentId: "pay_1", signature })).toBe(true);
    expect(rzp.verifyCheckout({ providerOrderId: "order_abc", providerPaymentId: "pay_2", signature })).toBe(false);
    expect(rzp.verifyCheckout({ providerOrderId: "order_abc", providerPaymentId: "pay_1", signature: "short" })).toBe(false);
  });

  it("checks webhooks against the raw body with the webhook secret and maps the events", () => {
    const body = JSON.stringify({ event: "payment.captured", created_at: 1, payload: { payment: { entity: { id: "pay_1", order_id: "order_abc", status: "captured", amount: 49900, method: "upi" } } } });
    expect(rzp.verifyWebhook(body, hmac("hook-secret", body))).toBe(true);
    expect(rzp.verifyWebhook(`${body} `, hmac("hook-secret", body))).toBe(false);
    expect(rzp.verifyWebhook(body, "")).toBe(false);
    expect(rzp.parseWebhook(body, "evt_9")).toEqual({ id: "evt_9", type: "payment.captured", providerOrderId: "order_abc", providerPaymentId: "pay_1", amountPaise: 49900, method: "upi" });
    const paid = body.replace("payment.captured", "order.paid");
    expect(rzp.parseWebhook(paid, null)).toMatchObject({ type: "payment.captured", id: "order.paid:pay_1:1" });
    const failed = JSON.stringify({ event: "payment.failed", payload: { payment: { entity: { id: "pay_2", order_id: "order_abc", status: "failed", amount: 49900, error_description: "Declined" } } } });
    expect(rzp.parseWebhook(failed, "e")).toMatchObject({ type: "payment.failed", reason: "Declined" });
    const refund = JSON.stringify({ event: "refund.processed", payload: { refund: { entity: { id: "rfnd_1", payment_id: "pay_1", amount: 100 } } } });
    expect(rzp.parseWebhook(refund, "e")).toMatchObject({ type: "refund.processed", providerRefundId: "rfnd_1" });
    expect(rzp.parseWebhook(JSON.stringify({ event: "payment.authorized", payload: {} }), "e")).toMatchObject({ type: "ignored", name: "payment.authorized" });
  });

  it("calls the REST API with basic auth and maps the replies", async () => {
    expect(await rzp.createOrder({ amountPaise: 49900, receipt: "SC-26-000001" })).toEqual({ providerOrderId: "order_abc" });
    const create = calls.find((c) => c.url.endsWith("/orders"))!;
    expect(create.init.headers).toMatchObject({ authorization: `Basic ${Buffer.from("rzp_test_key:key-secret").toString("base64")}` });
    expect(JSON.parse(String(create.init.body))).toMatchObject({ amount: 49900, currency: "INR", receipt: "SC-26-000001" });
    expect(await rzp.fetchOrderPayments("order_abc")).toEqual([{ providerPaymentId: "pay_1", providerOrderId: "order_abc", status: "captured", amountPaise: 49900, method: "upi", reason: undefined }]);
    expect(await rzp.fetchPayment("pay_1")).toMatchObject({ status: "failed", reason: "Card declined" });
    expect(await rzp.fetchPayment("pay_404")).toBeNull();
    expect(await rzp.refund({ providerPaymentId: "pay_1", amountPaise: 49900, receipt: "SC/CN/2026-27/000001" })).toEqual({ providerRefundId: "rfnd_1", status: "processed" });
    expect(await rzp.fetchRefunds("pay_1")).toEqual([{ providerRefundId: "rfnd_1", amountPaise: 49900, receipt: "SC/CN/2026-27/000001", status: "processed" }]);
    await expect(rzp.fetchOrderPayments("order_bad")).rejects.toThrow(/500/);
    expect(rzp.publicKey()).toBe("rzp_test_key");
  });

  it("refuses orders under ₹1 before calling Razorpay", async () => {
    const before = calls.length;
    await expect(rzp.createOrder({ amountPaise: 99, receipt: "SC-26-000002" })).rejects.toMatchObject({ code: "amount_too_small", status: 422 });
    await expect(rzp.createOrder({ amountPaise: 100.5, receipt: "SC-26-000002" })).rejects.toMatchObject({ code: "amount_too_small" });
    expect(calls.length).toBe(before);
    expect(await rzp.createOrder({ amountPaise: 100, receipt: "SC-26-000003" })).toEqual({ providerOrderId: "order_abc" });
  });

  it("turns rejected keys into 'payments unavailable', never a login prompt for the learner", async () => {
    const badKeys = new RazorpayPayments({ keyId: "rzp_test_wrong", keySecret: "nope", webhookSecret: "h", fetch: (async () => reply(401, { error: { description: "Authentication failed" } })) as unknown as typeof fetch });
    await expect(badKeys.createOrder({ amountPaise: 49900, receipt: "SC-26-000004" })).rejects.toMatchObject({ code: "payments_unavailable", status: 503 });
  });
});

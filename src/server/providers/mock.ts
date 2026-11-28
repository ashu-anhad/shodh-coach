import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

import { parseMuxEvent } from "./mux";
import type { Clock, EmailMessage, EmailProvider, MessageProvider, PaymentEvent, PaymentProvider, ProviderPayment, VideoProvider } from "./types";

export const systemClock: Clock = { now: () => new Date() };

/** A clock the test moves by hand. */
export function fixedClock(start: string | Date): Clock & { set(d: string | Date): void; advance(ms: number): void } {
  let t = new Date(start);
  return { now: () => new Date(t), set: (d) => { t = new Date(d); }, advance: (ms) => { t = new Date(t.getTime() + ms); } };
}

/** Collects what would have been sent, so tests can read it. */
export class MockEmail implements EmailProvider {
  sent: (EmailMessage & { id: string })[] = [];
  failNext = 0;
  async send(msg: EmailMessage) {
    if (this.failNext > 0) { this.failNext--; throw new Error("mock email provider is down"); }
    const id = `mail_${randomUUID()}`;
    this.sent.push({ ...msg, id });
    return { id };
  }
}

export class MockMessages implements MessageProvider {
  sent: { channel: "sms" | "whatsapp"; to: string; body: string }[] = [];
  async sendSms(to: string, body: string) { this.sent.push({ channel: "sms", to, body }); return { id: `sms_${randomUUID()}` }; }
  async sendWhatsApp(to: string, body: string) { this.sent.push({ channel: "whatsapp", to, body }); return { id: `wa_${randomUUID()}` }; }
}

/**
 * Behaves like Razorpay in test mode: orders, payments the test (or the development payment window) creates by hand, the
 * checkout signature (HMAC-SHA256 of "order|payment" with the key secret) and webhook signing (HMAC-SHA256 of the raw body).
 */
export class MockPayments implements PaymentProvider {
  readonly name = "mock" as const;
  orders: { providerOrderId: string; amountPaise: number; receipt: string }[] = [];
  payments = new Map<string, ProviderPayment>();
  refunds: { providerRefundId: string; providerPaymentId: string; amountPaise: number; receipt: string }[] = [];
  failNextRefund = 0;
  constructor(private secret = "mock-webhook-secret", private keySecret = "mock-key-secret") {}

  publicKey() { return "rzp_test_mock"; }
  async createOrder(input: { amountPaise: number; receipt: string }) {
    const providerOrderId = `order_${randomUUID().replaceAll("-", "").slice(0, 14)}`;
    this.orders.push({ providerOrderId, ...input });
    return { providerOrderId };
  }
  /** A payment attempt on a gateway order. "captured" succeeds, "failed" is declined, "authorized" is still waiting for the bank. */
  pay(providerOrderId: string, status: "captured" | "failed" | "authorized", opts: { method?: string; amountPaise?: number } = {}) {
    const order = this.orders.find((o) => o.providerOrderId === providerOrderId);
    if (!order) throw new Error(`mock gateway: unknown order ${providerOrderId}`);
    const providerPaymentId = `pay_${randomUUID().replaceAll("-", "").slice(0, 14)}`;
    const payment: ProviderPayment = { providerPaymentId, providerOrderId, status, amountPaise: opts.amountPaise ?? order.amountPaise, method: opts.method ?? "upi", reason: status === "failed" ? "Your bank declined the payment." : undefined };
    this.payments.set(providerPaymentId, payment);
    return { payment, signature: this.checkoutSignature(providerOrderId, providerPaymentId) };
  }
  /** The webhook the gateway would send for a payment, with its signature. */
  webhookFor(payment: ProviderPayment, id = `evt_${randomUUID().slice(0, 12)}`) {
    const event: PaymentEvent = payment.status === "captured"
      ? { id, type: "payment.captured", providerOrderId: payment.providerOrderId, providerPaymentId: payment.providerPaymentId, amountPaise: payment.amountPaise, method: payment.method }
      : { id, type: "payment.failed", providerOrderId: payment.providerOrderId, providerPaymentId: payment.providerPaymentId, amountPaise: payment.amountPaise, reason: payment.reason };
    const body = JSON.stringify(event);
    return { body, signature: this.sign(body), eventId: id };
  }
  checkoutSignature(providerOrderId: string, providerPaymentId: string) { return createHmac("sha256", this.keySecret).update(`${providerOrderId}|${providerPaymentId}`).digest("hex"); }
  verifyCheckout(input: { providerOrderId: string; providerPaymentId: string; signature: string }) { return safeEqualHex(this.checkoutSignature(input.providerOrderId, input.providerPaymentId), input.signature); }
  sign(rawBody: string) { return createHmac("sha256", this.secret).update(rawBody).digest("hex"); }
  verifyWebhook(rawBody: string, signature: string) { return safeEqualHex(this.sign(rawBody), signature); }
  parseWebhook(rawBody: string, eventId?: string | null): PaymentEvent {
    const e = JSON.parse(rawBody) as PaymentEvent;
    return eventId ? { ...e, id: eventId } : e;
  }
  async fetchPayment(id: string) { return this.payments.get(id) ?? null; }
  async fetchOrderPayments(providerOrderId: string) { return [...this.payments.values()].filter((p) => p.providerOrderId === providerOrderId); }
  async fetchRefunds(providerPaymentId: string) {
    return this.refunds.filter((r) => r.providerPaymentId === providerPaymentId).map((r) => ({ providerRefundId: r.providerRefundId, amountPaise: r.amountPaise, receipt: r.receipt, status: "processed" as const }));
  }
  /** Test hook: the next refund is made at the gateway but the reply is lost (a timeout). */
  loseNextRefundReply = 0;
  async refund(input: { providerPaymentId: string; amountPaise: number; receipt: string }) {
    if (this.failNextRefund > 0) { this.failNextRefund--; throw new Error("mock gateway: refund failed"); }
    const providerRefundId = `rfnd_${randomUUID().replaceAll("-", "").slice(0, 14)}`;
    this.refunds.push({ providerRefundId, ...input });
    if (this.loseNextRefundReply > 0) { this.loseNextRefundReply--; throw new Error("mock gateway: timed out"); }
    return { providerRefundId, status: "processed" as const };
  }
}

function safeEqualHex(expected: string, given: string) {
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Video without Mux. The upload URL is the development route `/api/dev/video-upload/[uploadId]`, which takes the file and
 * marks the video ready with a `mock-` playback id; the player shows its stand-in for those. Webhooks are signed like Mux's,
 * with a secret everyone knows, so this provider is never used in production (see providers/index.ts).
 */
export class MockVideo implements VideoProvider {
  readonly name = "mock" as const;
  readonly uploads = new Map<string, { passthrough: string; assetId?: string }>();
  constructor(readonly secret = "mock-mux-webhook-secret") {}
  async createUpload({ passthrough, corsOrigin }: { passthrough: string; corsOrigin: string }) {
    const uploadId = `mock-upload-${randomUUID().slice(0, 12)}`;
    this.uploads.set(uploadId, { passthrough });
    return { uploadId, uploadUrl: `${corsOrigin}/api/dev/video-upload/${uploadId}` };
  }
  async getUpload(uploadId: string) {
    const u = this.uploads.get(uploadId);
    return u ? { status: u.assetId ? ("asset_created" as const) : ("waiting" as const), assetId: u.assetId } : null;
  }
  async getAsset(assetId: string) {
    const entry = [...this.uploads.values()].find((u) => u.assetId === assetId);
    return entry ? { status: "ready" as const, playbackId: `mock-${assetId}`, durationSec: 60, passthrough: entry.passthrough } : null;
  }
  async deleteAsset() {}
  async playbackToken(playbackId: string, ttl = 21600) { return Buffer.from(JSON.stringify({ sub: playbackId, aud: "v", exp: Math.floor(Date.now() / 1000) + ttl })).toString("base64url"); }
  /** Tests and the development upload route sign events the way Mux does. */
  sign(rawBody: string, at: Date) {
    const t = Math.floor(at.getTime() / 1000);
    return `t=${t},v1=${createHmac("sha256", this.secret).update(`${t}.${rawBody}`).digest("hex")}`;
  }
  verifyWebhook(rawBody: string, header: string, now: Date) {
    const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=", 2) as [string, string]));
    if (!parts.t || !parts.v1 || Math.abs(now.getTime() / 1000 - Number(parts.t)) > 300) return false;
    const expected = Buffer.from(createHmac("sha256", this.secret).update(`${parts.t}.${rawBody}`).digest("hex"));
    const given = Buffer.from(parts.v1);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }
  parseWebhook(rawBody: string) { return parseMuxEvent(rawBody); }
}

/** Until Google credentials exist the browser uses the prototype's account chooser through a development-only route. */
export class MockGoogle {
  authUrl(): string | null { return null; }
  async exchange(): Promise<never> { throw new Error("Google sign-in is not configured"); }
}

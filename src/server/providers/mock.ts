import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

import type { Clock, EmailMessage, EmailProvider, MessageProvider, PaymentEvent, PaymentProvider, VideoProvider } from "./types";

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

/** Behaves like Razorpay's webhook signing (HMAC-SHA256 of the raw body, hex). */
export class MockPayments implements PaymentProvider {
  orders: { providerOrderId: string; amountPaise: number; receipt: string }[] = [];
  payments = new Map<string, { status: "captured" | "failed" | "created"; amountPaise: number }>();
  constructor(private secret = "mock-webhook-secret") {}

  async createOrder(input: { amountPaise: number; receipt: string }) {
    const providerOrderId = `order_${randomUUID().slice(0, 14)}`;
    this.orders.push({ providerOrderId, ...input });
    return { providerOrderId };
  }
  sign(rawBody: string) { return createHmac("sha256", this.secret).update(rawBody).digest("hex"); }
  verifyWebhook(rawBody: string, signature: string) {
    const a = Buffer.from(this.sign(rawBody));
    const b = Buffer.from(signature);
    return a.length === b.length && timingSafeEqual(a, b);
  }
  parseWebhook(rawBody: string): PaymentEvent { return JSON.parse(rawBody) as PaymentEvent; }
  async fetchPayment(id: string) { return this.payments.get(id) ?? { status: "created" as const, amountPaise: 0 }; }
}

export class MockVideo implements VideoProvider {
  async createUpload() { const assetId = `asset_${randomUUID().slice(0, 10)}`; return { assetId, uploadUrl: `https://mock-video.invalid/upload/${assetId}` }; }
  async playbackToken(assetId: string, userId: string, ttl = 21600) { return Buffer.from(JSON.stringify({ assetId, userId, exp: Date.now() + ttl * 1000 })).toString("base64url"); }
}

/** Until Google credentials exist the browser uses the prototype's account chooser through a development-only route. */
export class MockGoogle {
  authUrl() { return null; }
  async exchange(): Promise<never> { throw new Error("Google sign-in is not configured"); }
}

import { createHmac, timingSafeEqual } from "node:crypto";

import { AppError } from "~/lib/errors";
import { log } from "../log";
import type { PaymentEvent, PaymentProvider, ProviderPayment } from "./types";

const API = "https://api.razorpay.com/v1";
/** Razorpay refuses orders under ₹1. */
const MIN_AMOUNT_PAISE = 100;

interface RzpPayment { id: string; order_id: string; status: ProviderPayment["status"]; amount: number; method?: string; error_description?: string | null }

const toPayment = (p: RzpPayment): ProviderPayment => ({ providerPaymentId: p.id, providerOrderId: p.order_id, status: p.status, amountPaise: p.amount, method: p.method, reason: p.error_description ?? undefined });

function hmacHex(secret: string, data: string) {
  return createHmac("sha256", secret).update(data).digest("hex");
}
function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Razorpay over its REST API (no SDK). Test keys (rzp_test_...) run against test mode; live keys need KYC (decision D7).
 * Payments must be set to auto-capture in the Razorpay dashboard, so a successful payment arrives as "captured".
 */
export class RazorpayPayments implements PaymentProvider {
  readonly name = "razorpay" as const;
  constructor(private cfg: { keyId: string; keySecret: string; webhookSecret: string; fetch?: typeof fetch }) {}

  private async call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const res = await (this.cfg.fetch ?? fetch)(`${API}${path}`, {
      method,
      headers: { authorization: `Basic ${Buffer.from(`${this.cfg.keyId}:${this.cfg.keySecret}`).toString("base64")}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: { description?: string } };
    // Rejected keys are our setup problem, not the learner's: say payments are unavailable and log the reason.
    if (res.status === 401) {
      log("error", "razorpay_auth_failed", { path: path.split("/")[1], detail: data.error?.description });
      throw new AppError("payments_unavailable", "Online payments are not available right now. Please try again later or contact support.", 503);
    }
    if (!res.ok) throw new Error(`Razorpay ${method} ${path.split("/")[1]} failed (${res.status}): ${data.error?.description ?? "no detail"}`);
    return data;
  }

  publicKey() { return this.cfg.keyId; }

  async createOrder(input: { amountPaise: number; receipt: string; notes?: Record<string, string> }) {
    if (!Number.isInteger(input.amountPaise) || input.amountPaise < MIN_AMOUNT_PAISE) throw new AppError("amount_too_small", "Online payments start at ₹1. Please contact support to complete this order.", 422);
    const o = await this.call<{ id: string }>("POST", "/orders", { amount: input.amountPaise, currency: "INR", receipt: input.receipt.slice(0, 40), notes: input.notes ?? {} });
    return { providerOrderId: o.id };
  }

  verifyCheckout(input: { providerOrderId: string; providerPaymentId: string; signature: string }) {
    return safeEqual(hmacHex(this.cfg.keySecret, `${input.providerOrderId}|${input.providerPaymentId}`), input.signature);
  }

  verifyWebhook(rawBody: string, signature: string) {
    return !!signature && safeEqual(hmacHex(this.cfg.webhookSecret, rawBody), signature);
  }

  parseWebhook(rawBody: string, eventId?: string | null): PaymentEvent {
    const body = JSON.parse(rawBody) as { event: string; created_at?: number; payload?: { payment?: { entity: RzpPayment }; refund?: { entity: { id: string; payment_id: string; amount: number } } } };
    const payment = body.payload?.payment?.entity;
    const fallbackId = `${body.event}:${payment?.id ?? body.payload?.refund?.entity.id ?? ""}:${body.created_at ?? ""}`;
    const id = eventId || fallbackId;
    if ((body.event === "payment.captured" || body.event === "order.paid") && payment) return { id, type: "payment.captured", providerOrderId: payment.order_id, providerPaymentId: payment.id, amountPaise: payment.amount, method: payment.method };
    if (body.event === "payment.failed" && payment) return { id, type: "payment.failed", providerOrderId: payment.order_id, providerPaymentId: payment.id, amountPaise: payment.amount, reason: payment.error_description ?? undefined };
    const refund = body.payload?.refund?.entity;
    if (body.event === "refund.processed" && refund) return { id, type: "refund.processed", providerPaymentId: refund.payment_id, providerRefundId: refund.id, amountPaise: refund.amount };
    return { id, type: "ignored", name: body.event };
  }

  async fetchPayment(providerPaymentId: string) {
    try {
      return toPayment(await this.call<RzpPayment>("GET", `/payments/${encodeURIComponent(providerPaymentId)}`));
    } catch (e) {
      if (e instanceof Error && e.message.includes("(400)")) return null; // unknown payment id
      throw e;
    }
  }

  async fetchOrderPayments(providerOrderId: string) {
    const r = await this.call<{ items: RzpPayment[] }>("GET", `/orders/${encodeURIComponent(providerOrderId)}/payments`);
    return r.items.map(toPayment);
  }

  async fetchRefunds(providerPaymentId: string) {
    const r = await this.call<{ items: { id: string; amount: number; receipt?: string | null; status: string }[] }>("GET", `/payments/${encodeURIComponent(providerPaymentId)}/refunds`);
    return r.items.map((x) => ({ providerRefundId: x.id, amountPaise: x.amount, receipt: x.receipt ?? undefined, status: x.status === "processed" ? ("processed" as const) : x.status === "failed" ? ("failed" as const) : ("pending" as const) }));
  }

  async refund(input: { providerPaymentId: string; amountPaise: number; receipt: string }) {
    const r = await this.call<{ id: string; status: string }>("POST", `/payments/${encodeURIComponent(input.providerPaymentId)}/refund`, { amount: input.amountPaise, speed: "normal", receipt: input.receipt.slice(0, 40) });
    return { providerRefundId: r.id, status: r.status === "processed" ? ("processed" as const) : ("pending" as const) };
  }
}

import { AppError } from "~/lib/errors";
import type { Db } from "../db/client";
import { loadEnv, need, type Env } from "../env";
import { dbFileStore } from "./files";
import { MockEmail, MockGoogle, MockMessages, MockPayments, MockVideo, systemClock } from "./mock";
import { RazorpayPayments } from "./razorpay";
import type { PaymentProvider, Providers } from "./types";

/**
 * The providers for this run. In "mock" mode (the default, and always in tests) nothing leaves the machine. The live
 * implementations (Razorpay, Mux, the email service) are added in the phases that need them and chosen here by PROVIDER_MODE.
 */
// One set of mocks per server process (kept across hot reloads), so the development outbox shows what was "sent".
const g = globalThis as unknown as { __mocks?: { email: MockEmail; messages: MockMessages; payments: MockPayments; video: MockVideo; google: MockGoogle } };

export function mockProviders() {
  return (g.__mocks ??= { email: new MockEmail(), messages: new MockMessages(), payments: new MockPayments(), video: new MockVideo(), google: new MockGoogle() });
}

/**
 * In production without Razorpay, payments are switched off: the mock gateway's secrets are public, so it must never be
 * able to confirm a payment there. Everything else (emails, jobs) keeps working.
 */
const paymentsOff: PaymentProvider = {
  name: "mock",
  publicKey: () => "",
  createOrder: async () => { throw new AppError("payments_unavailable", "Online payments are not available yet. Please contact support.", 503); },
  verifyCheckout: () => false,
  verifyWebhook: () => false,
  parseWebhook: () => { throw new AppError("payments_unavailable", "Payments are not configured.", 503); },
  fetchPayment: async () => null,
  fetchOrderPayments: async () => [],
  fetchRefunds: async () => [],
  refund: async () => { throw new AppError("payments_unavailable", "Payments are not configured.", 503); },
};

/** Razorpay when PAYMENT_PROVIDER=razorpay (test keys for test mode), otherwise the mock gateway (never in production). */
export function paymentProvider(env: Env = loadEnv()): PaymentProvider {
  if (env.PAYMENT_PROVIDER !== "razorpay") return env.NODE_ENV === "production" ? paymentsOff : mockProviders().payments;
  return new RazorpayPayments({ keyId: need(env, "RAZORPAY_KEY_ID"), keySecret: need(env, "RAZORPAY_KEY_SECRET"), webhookSecret: need(env, "RAZORPAY_WEBHOOK_SECRET") });
}

export function getProviders(db: Db, env = loadEnv()): Providers {
  if (env.PROVIDER_MODE === "live") throw new Error("Live providers are not built yet. Use PROVIDER_MODE=mock.");
  return { clock: systemClock, ...mockProviders(), payments: paymentProvider(env), files: dbFileStore(db) };
}

export type * from "./types";

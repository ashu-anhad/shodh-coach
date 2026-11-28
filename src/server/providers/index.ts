import { AppError } from "~/lib/errors";
import type { Db } from "../db/client";
import { site } from "~/config/site";
import { loadEnv, need, type Env } from "../env";
import { dbFileStore } from "./files";
import { LiveGoogle } from "./google";
import { MockEmail, MockGoogle, MockMessages, MockPayments, MockVideo, systemClock } from "./mock";
import { MuxVideo } from "./mux";
import { RazorpayPayments } from "./razorpay";
import { ResendEmail } from "./resend";
import type { EmailProvider, GoogleProvider, PaymentProvider, Providers, VideoProvider } from "./types";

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

/** Like payments: without Mux in production, video uploads are off, because the mock's webhook secret is public. */
const videoOff: VideoProvider = {
  name: "mock",
  createUpload: async () => { throw new AppError("video_unavailable", "Video uploads are not set up yet. Please contact the administrator.", 503); },
  getUpload: async () => null,
  getAsset: async () => null,
  deleteAsset: async () => {},
  playbackToken: async () => { throw new AppError("video_unavailable", "Video is not available yet.", 503); },
  verifyWebhook: () => false,
  parseWebhook: () => { throw new AppError("video_unavailable", "Video is not configured.", 503); },
};

/** Mux when VIDEO_PROVIDER=mux, otherwise the mock (never in production). */
export function videoProvider(env: Env = loadEnv()): VideoProvider {
  if (env.VIDEO_PROVIDER !== "mux") return env.NODE_ENV === "production" ? videoOff : mockProviders().video;
  return new MuxVideo({ tokenId: need(env, "MUX_TOKEN_ID"), tokenSecret: need(env, "MUX_TOKEN_SECRET"), signingKeyId: need(env, "MUX_SIGNING_KEY_ID"), signingKeyPrivate: need(env, "MUX_SIGNING_KEY_PRIVATE"), webhookSecret: need(env, "MUX_WEBHOOK_SECRET") });
}

/**
 * Without Resend in production, sending fails (the job is retried, then marked failed, and the delivery log says why)
 * instead of vanishing into the mock outbox.
 */
const emailOff: EmailProvider = {
  send: async () => { throw new Error("Email is not configured: set EMAIL_PROVIDER=resend and EMAIL_API_KEY."); },
};

/** Resend when EMAIL_PROVIDER=resend, otherwise the mock outbox (never in production). */
export function emailProvider(env: Env = loadEnv()): EmailProvider {
  if (env.EMAIL_PROVIDER !== "resend") return env.NODE_ENV === "production" ? emailOff : mockProviders().email;
  return new ResendEmail({ apiKey: need(env, "EMAIL_API_KEY"), from: env.EMAIL_FROM, replyTo: site.supportEmail });
}

/** Live Google sign-in when both credentials are set; otherwise the development account chooser (never in production). */
export function googleProvider(env: Env = loadEnv()): GoogleProvider {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return mockProviders().google;
  return new LiveGoogle({ clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET, redirectUri: `${env.APP_URL.replace(/\/$/, "")}/api/auth/google/callback` });
}

export function getProviders(db: Db, env = loadEnv()): Providers {
  if (env.PROVIDER_MODE === "live") throw new Error("Live providers are not built yet. Use PROVIDER_MODE=mock.");
  return { clock: systemClock, ...mockProviders(), email: emailProvider(env), payments: paymentProvider(env), video: videoProvider(env), google: googleProvider(env), files: dbFileStore(db) };
}

export type * from "./types";

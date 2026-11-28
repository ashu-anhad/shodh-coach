/** Everything outside the app sits behind one of these interfaces, so tests use a mock and the live service is swapped in by settings. */
export interface Clock {
  now(): Date;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** The same key never sends twice (a retried job after a lost reply). */
  idempotencyKey?: string;
}
export interface EmailProvider {
  send(msg: EmailMessage): Promise<{ id: string }>;
}

export interface MessageProvider {
  sendSms(to: string, body: string): Promise<{ id: string }>;
  sendWhatsApp(to: string, body: string): Promise<{ id: string }>;
}

export type PaymentEvent =
  | { id: string; type: "payment.captured"; providerOrderId: string; providerPaymentId: string; amountPaise: number; method?: string }
  | { id: string; type: "payment.failed"; providerOrderId: string; providerPaymentId: string; amountPaise: number; reason?: string }
  | { id: string; type: "refund.processed"; providerPaymentId: string; providerRefundId: string; amountPaise: number }
  | { id: string; type: "ignored"; name: string };

/** A payment as the gateway reports it. */
export interface ProviderPayment {
  providerPaymentId: string;
  providerOrderId: string;
  status: "created" | "authorized" | "captured" | "failed" | "refunded";
  amountPaise: number;
  method?: string;
  reason?: string;
}

export interface PaymentProvider {
  readonly name: "mock" | "razorpay";
  /** The public key the browser checkout needs. Never the secret. */
  publicKey(): string;
  createOrder(input: { amountPaise: number; receipt: string; notes?: Record<string, string> }): Promise<{ providerOrderId: string }>;
  /** The signature the checkout window returns to the browser, checked with the key secret. A browser cannot forge it. */
  verifyCheckout(input: { providerOrderId: string; providerPaymentId: string; signature: string }): boolean;
  /** True only when the signature matches the raw request body. Never trust a webhook without this. */
  verifyWebhook(rawBody: string, signature: string): boolean;
  /** `eventId` is the gateway's delivery id header, used to ignore a repeated webhook. */
  parseWebhook(rawBody: string, eventId?: string | null): PaymentEvent;
  /** Ask the gateway what really happened (used to confirm a browser callback and to reconcile a missed webhook). */
  fetchPayment(providerPaymentId: string): Promise<ProviderPayment | null>;
  fetchOrderPayments(providerOrderId: string): Promise<ProviderPayment[]>;
  /** Refunds already made on a payment, to avoid refunding twice after a lost reply. */
  fetchRefunds(providerPaymentId: string): Promise<{ providerRefundId: string; amountPaise: number; receipt?: string; status: "processed" | "pending" | "failed" }[]>;
  refund(input: { providerPaymentId: string; amountPaise: number; receipt: string }): Promise<{ providerRefundId: string; status: "processed" | "pending" }>;
}

/** A Mux webhook, reduced to what the app acts on. `passthrough` is our video row id, set when the upload was created. */
export type VideoEvent =
  | { id: string; type: "upload.asset_created"; uploadId: string; assetId: string }
  | { id: string; type: "asset.ready"; assetId: string; uploadId?: string; playbackId?: string; durationSec?: number; passthrough?: string }
  | { id: string; type: "asset.errored" | "upload.errored"; assetId?: string; uploadId?: string; passthrough?: string; message?: string }
  | { id: string; type: "ignored"; name: string };

export interface VideoAsset { status: "preparing" | "ready" | "errored"; playbackId?: string; durationSec?: number; passthrough?: string }

export interface VideoProvider {
  readonly name: "mock" | "mux";
  /** A one-time URL the browser uploads the file to directly (it never passes through our server). */
  createUpload(input: { passthrough: string; corsOrigin: string }): Promise<{ uploadUrl: string; uploadId: string }>;
  getUpload(uploadId: string): Promise<{ status: "waiting" | "asset_created" | "errored" | "cancelled" | "timed_out"; assetId?: string } | null>;
  getAsset(assetId: string): Promise<VideoAsset | null>;
  deleteAsset(assetId: string): Promise<void>;
  /** A short-lived signed token for one playback id. Only the server can make one. */
  playbackToken(playbackId: string, ttlSeconds?: number): Promise<string>;
  /** True only when the `mux-signature` header matches the raw body and is recent. */
  verifyWebhook(rawBody: string, signatureHeader: string, now: Date): boolean;
  parseWebhook(rawBody: string): VideoEvent;
}

export interface StoredFile {
  id: string;
  name: string;
  mime: string;
  data: Buffer;
}
export interface FileStore {
  put(file: { name: string; mime: string; data: Buffer; ownerId?: string }): Promise<{ id: string }>;
  get(id: string): Promise<StoredFile | null>;
  remove(id: string): Promise<void>;
}

export interface GoogleProfileLike { sub: string; email: string; name: string; emailVerified: boolean }
export interface GoogleProvider {
  /** Where to send the browser to sign in. Null while Google is not configured. */
  authUrl(p: { state: string; nonce: string; codeChallenge: string }): string | null;
  exchange(p: { code: string; codeVerifier: string; nonce: string }): Promise<GoogleProfileLike>;
}

export interface Providers {
  clock: Clock;
  email: EmailProvider;
  messages: MessageProvider;
  payments: PaymentProvider;
  video: VideoProvider;
  files: FileStore;
  google: GoogleProvider;
}

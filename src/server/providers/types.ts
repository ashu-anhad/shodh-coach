/** Everything outside the app sits behind one of these interfaces, so tests use a mock and the live service is swapped in by settings. */
export interface Clock {
  now(): Date;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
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
  | { id: string; type: "refund.processed"; providerPaymentId: string; amountPaise: number };

export interface PaymentProvider {
  createOrder(input: { amountPaise: number; receipt: string }): Promise<{ providerOrderId: string }>;
  /** True only when the signature matches the raw request body. Never trust a webhook without this. */
  verifyWebhook(rawBody: string, signature: string): boolean;
  parseWebhook(rawBody: string): PaymentEvent;
  /** Ask the gateway what really happened to a payment (used to reconcile a missed webhook). */
  fetchPayment(providerPaymentId: string): Promise<{ status: "captured" | "failed" | "created"; amountPaise: number }>;
}

export interface VideoProvider {
  createUpload(): Promise<{ uploadUrl: string; assetId: string }>;
  playbackToken(assetId: string, userId: string, ttlSeconds?: number): Promise<string>;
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
  authUrl(state: string): string | null;
  exchange(code: string): Promise<GoogleProfileLike>;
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

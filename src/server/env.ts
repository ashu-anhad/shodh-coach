import { z } from "zod";

/** Server settings, read once and checked. Secrets are never sent to the browser (no NEXT_PUBLIC_ prefix). */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url().default("http://localhost:3000"),
  // Pooled connection for the running app (Supabase transaction pooler, port 6543).
  DATABASE_URL: z.string().optional(),
  // Connections per server instance. Vercel runs many requests at once in one instance, so raise it with care: every
  // instance holds this many connections to the Supabase pooler.
  DB_POOL_MAX: z.coerce.number().int().min(1).max(20).default(3),
  // Direct connection for migrations, or its parts.
  DATABASE_DIRECT_URL: z.string().optional(),
  DB_HOST: z.string().optional(),
  DB_PORT: z.string().default("5432"),
  DB_NAME: z.string().default("postgres"),
  DB_USER: z.string().default("postgres"),
  DB_PASSWORD: z.string().optional(),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET needs at least 32 characters").optional(),
  CRON_SECRET: z.string().min(16, "CRON_SECRET needs at least 16 characters").optional(),
  PROVIDER_MODE: z.enum(["mock", "live"]).default("mock"),
  // Payments can go live (Razorpay test or live keys) while the other providers are still mocks.
  PAYMENT_PROVIDER: z.enum(["mock", "razorpay"]).default("mock"),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  // Video goes live (Mux) independently of the other providers. Signed playback needs a signing key (id and base64 PEM).
  VIDEO_PROVIDER: z.enum(["mock", "mux"]).default("mock"),
  MUX_TOKEN_ID: z.string().optional(),
  MUX_TOKEN_SECRET: z.string().optional(),
  MUX_SIGNING_KEY_ID: z.string().optional(),
  MUX_SIGNING_KEY_PRIVATE: z.string().optional(),
  MUX_WEBHOOK_SECRET: z.string().optional(),
  // Google sign-in (OAuth client of type "Web application"; redirect URI {APP_URL}/api/auth/google/callback).
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  // Email goes live (Resend) independently of the other providers. EMAIL_API_KEY is the Resend API key (re_...).
  EMAIL_PROVIDER: z.enum(["mock", "resend"]).default("mock"),
  EMAIL_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("ShodhCoach <no-reply@shodhcoach.com>"),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) throw new Error(`Invalid server settings: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  return parsed.data;
}

/** A secret the feature cannot work without. Fails with a clear message instead of using a weak default. */
export function need<K extends keyof Env>(env: Env, key: K): NonNullable<Env[K]> {
  const v = env[key];
  if (v === undefined || v === null || v === "") throw new Error(`${String(key)} is not set. Add it to .env.local (and to the hosting settings).`);
  return v as NonNullable<Env[K]>;
}

/** The connection string the running app uses: the pooled URL if set, otherwise the direct one built from its parts. */
export function databaseUrl(env: Env): string | undefined {
  if (env.DATABASE_URL) return env.DATABASE_URL;
  if (env.DB_HOST && env.DB_PASSWORD) return `postgresql://${encodeURIComponent(env.DB_USER)}:${encodeURIComponent(env.DB_PASSWORD)}@${env.DB_HOST}:${env.DB_PORT}/${env.DB_NAME}`;
  return env.DATABASE_DIRECT_URL;
}

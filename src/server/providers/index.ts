import type { Db } from "../db/client";
import { loadEnv } from "../env";
import { dbFileStore } from "./files";
import { MockEmail, MockGoogle, MockMessages, MockPayments, MockVideo, systemClock } from "./mock";
import type { Providers } from "./types";

/**
 * The providers for this run. In "mock" mode (the default, and always in tests) nothing leaves the machine. The live
 * implementations (Razorpay, Mux, the email service) are added in the phases that need them and chosen here by PROVIDER_MODE.
 */
// One set of mocks per server process (kept across hot reloads), so the development outbox shows what was "sent".
const g = globalThis as unknown as { __mocks?: { email: MockEmail; messages: MockMessages; payments: MockPayments; video: MockVideo; google: MockGoogle } };

export function mockProviders() {
  return (g.__mocks ??= { email: new MockEmail(), messages: new MockMessages(), payments: new MockPayments(), video: new MockVideo(), google: new MockGoogle() });
}

export function getProviders(db: Db, env = loadEnv()): Providers {
  if (env.PROVIDER_MODE === "live") throw new Error("Live providers are not built yet. Use PROVIDER_MODE=mock.");
  return { clock: systemClock, ...mockProviders(), files: dbFileStore(db) };
}

export type * from "./types";

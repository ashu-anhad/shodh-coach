import { describe, expect, it, vi } from "vitest";

import { loadEnv } from "../env";
import { emailProvider } from "./index";
import { MockEmail } from "./mock";
import { ResendEmail } from "./resend";

const cfg = { apiKey: "re_test_123", from: "ShodhCoach <no-reply@shodhcoach.com>", replyTo: "support@shodhcoach.com" };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("Resend email provider", () => {
  it("sends plain text from our address with the key, reply-to and idempotency key", async () => {
    const fetchFn = vi.fn(async () => reply(200, { id: "em_1" }));
    const out = await new ResendEmail(cfg, fetchFn as unknown as typeof fetch).send({ to: "scholar@example.in", subject: "Verify your email", text: "Hello", idempotencyKey: "email-job-1" });
    expect(out).toEqual({ id: "em_1" });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer re_test_123");
    expect(headers["idempotency-key"]).toBe("email-job-1");
    expect(JSON.parse(String(init.body))).toEqual({ from: cfg.from, to: ["scholar@example.in"], subject: "Verify your email", text: "Hello", reply_to: "support@shodhcoach.com" });
  });

  it("throws with Resend's reason, so the job is retried and the delivery log shows why", async () => {
    const g = new ResendEmail(cfg, (async () => reply(403, { name: "validation_error", message: "The shodhcoach.com domain is not verified." })) as unknown as typeof fetch);
    await expect(g.send({ to: "a@b.in", subject: "s", text: "t" })).rejects.toThrow(/403 validation_error.*not verified/);
  });

  it("is chosen by EMAIL_PROVIDER=resend; production without it refuses to pretend", async () => {
    expect(emailProvider(loadEnv({ EMAIL_PROVIDER: "resend", EMAIL_API_KEY: "re_x" }))).toBeInstanceOf(ResendEmail);
    expect(emailProvider(loadEnv({}))).toBeInstanceOf(MockEmail);
    await expect(emailProvider(loadEnv({ NODE_ENV: "production" })).send({ to: "a@b.in", subject: "s", text: "t" })).rejects.toThrow(/not configured/);
    expect(() => emailProvider(loadEnv({ EMAIL_PROVIDER: "resend" }))).toThrow(/EMAIL_API_KEY is not set/);
  });
});

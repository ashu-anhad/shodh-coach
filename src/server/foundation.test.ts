import { verify } from "@node-rs/argon2";
import { count, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { createSeedState } from "~/data/seed";
import { AppError } from "~/lib/errors";
import { type Db } from "./db/client";
import { rowsOf } from "./db/rows";
import * as t from "./db/schema";
import { createTestDb } from "./db/testing";
import { databaseUrl, loadEnv, need } from "./env";
import { route, type SessionUser } from "./api";
import { recordAudit } from "./audit";
import { handlers } from "./jobs/handlers";
import { backoffMs, claimDue, enqueue, MAX_ATTEMPTS, runJobs } from "./jobs/runner";
import { dbFileStore, MAX_FILE_BYTES } from "./providers/files";
import { fixedClock, MockEmail, MockGoogle, MockMessages, MockPayments, MockVideo } from "./providers/mock";
import type { Providers } from "./providers/types";
import { seedDatabase, wipe } from "./seed";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => { ({ db, close } = await createTestDb()); }, 60000);
afterAll(async () => { await close(); });

describe("settings", () => {
  it("applies defaults and rejects weak secrets", () => {
    expect(loadEnv({}).PROVIDER_MODE).toBe("mock");
    expect(() => loadEnv({ SESSION_SECRET: "short" })).toThrow(/SESSION_SECRET/);
    expect(() => need(loadEnv({}), "SESSION_SECRET")).toThrow(/not set/);
  });
  it("builds the database URL and encodes special characters in the password", () => {
    const url = databaseUrl(loadEnv({ DB_HOST: "db.example.co", DB_PASSWORD: "p@ss/w:rd#1" }));
    expect(url).toBe("postgresql://postgres:p%40ss%2Fw%3Ard%231@db.example.co:5432/postgres");
    expect(databaseUrl(loadEnv({ DATABASE_URL: "postgresql://pooled", DB_HOST: "x", DB_PASSWORD: "y" }))).toBe("postgresql://pooled");
  });
});

describe("api wrapper", () => {
  const post = (body: unknown, headers: Record<string, string> = { "content-type": "application/json" }) => new Request("http://x/api", { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
  const base = { getDb: () => db };
  const admin: SessionUser = { id: "u1", roles: ["finance"], permissions: new Set(["order.view"]) };

  it("validates the body and returns clean errors", async () => {
    const h = route({ ...base, body: z.object({ n: z.number().min(1, "Enter a number of at least 1.") }) }, async ({ body }) => ({ n: body.n * 2 }));
    expect(await (await h(post({ n: 4 }))).json()).toEqual({ n: 8 });
    const bad = await h(post({ n: 0 }));
    expect(bad.status).toBe(422);
    expect(await bad.json()).toEqual({ code: "invalid_input", message: "Enter a number of at least 1." });
    expect((await h(post("{not json"))).status).toBe(400);
    expect((await h(post({ n: 1 }, { "content-type": "text/plain" }))).status).toBe(415);
  });
  it("needs a login, then the permission", async () => {
    const needLogin = route({ ...base, auth: true }, async () => "ok");
    expect((await needLogin(post({}))).status).toBe(401);
    const h = route({ ...base, permission: ["order.manage"], resolveUser: async () => admin }, async () => "ok");
    expect((await h(post({}))).status).toBe(403);
    const allowed = route({ ...base, permission: ["order.view"], resolveUser: async () => admin }, async ({ user }) => ({ id: user?.id }));
    expect(await (await allowed(post({}))).json()).toEqual({ id: "u1" });
  });
  it("maps AppError to its status, hides unexpected errors and always sets a request id", async () => {
    const e1 = route(base, async () => { throw new AppError("coupon_exhausted", "This coupon has been fully used.", 422); });
    const r1 = await e1(post({}));
    expect(r1.status).toBe(422);
    expect(await r1.json()).toEqual({ code: "coupon_exhausted", message: "This coupon has been fully used." });
    expect(r1.headers.get("x-request-id")).toBeTruthy();
    const silent = console.error;
    console.error = () => {};
    const r2 = await route(base, async () => { throw new Error("password=secret in a stack trace"); })(post({}));
    console.error = silent;
    expect(r2.status).toBe(500);
    expect(JSON.stringify(await r2.json())).not.toContain("secret");
  });
  it("passes route parameters", async () => {
    const h = route(base, async ({ params }) => params);
    expect(await (await h(post({}), { params: Promise.resolve({ id: "c1" }) })).json()).toEqual({ id: "c1" });
  });
});

describe("providers", () => {
  it("signs and verifies webhooks, rejecting a forged one", () => {
    const p = new MockPayments("s3cret-secret");
    const body = JSON.stringify({ id: "evt_1", type: "payment.captured", providerOrderId: "o", providerPaymentId: "p", amountPaise: 100 });
    expect(p.verifyWebhook(body, p.sign(body))).toBe(true);
    expect(p.verifyWebhook(body, p.sign(body + " ")) ).toBe(false);
    expect(p.verifyWebhook(body, "bad")).toBe(false);
    expect(p.parseWebhook(body).type).toBe("payment.captured");
  });
  it("collects messages and issues playback tokens", async () => {
    const m = new MockMessages();
    await m.sendSms("+919800000000", "Your OTP is 123456");
    expect(m.sent).toHaveLength(1);
    const v = new MockVideo();
    const { uploadUrl } = await v.createUpload({ passthrough: "video-1", corsOrigin: "http://localhost:3000" });
    expect(uploadUrl).toMatch(/^http:\/\/localhost:3000\/api\/dev\/video-upload\/mock-upload-/);
    expect(JSON.parse(Buffer.from(await v.playbackToken("mock-p1"), "base64url").toString())).toMatchObject({ sub: "mock-p1", aud: "v" });
  });
  it("stores files in the database and enforces type and size", async () => {
    const store = dbFileStore(db);
    const { id } = await store.put({ name: "notes.pdf", mime: "application/pdf", data: Buffer.from("hello") });
    expect((await store.get(id))?.data.toString()).toBe("hello");
    await expect(store.put({ name: "run.exe", mime: "x", data: Buffer.from("x") })).rejects.toMatchObject({ code: "bad_file_type" });
    await expect(store.put({ name: "big.pdf", mime: "x", data: Buffer.alloc(MAX_FILE_BYTES + 1) })).rejects.toMatchObject({ code: "file_too_large" });
    await store.remove(id);
    expect(await store.get(id)).toBeNull();
  });
});

describe("audit log", () => {
  it("appends entries", async () => {
    await recordAudit(db, { actorId: "u1", action: "test.action", entity: "Thing 1", detail: "done" });
    const [row] = await db.select().from(t.auditLog).where(eq(t.auditLog.action, "test.action"));
    expect(row).toMatchObject({ actorId: "u1", entity: "Thing 1", detail: "done" });
  });
});

describe("job runner", () => {
  const clock = fixedClock("2026-12-01T10:00:00.000Z");
  const email = new MockEmail();
  const providers = { clock, email, messages: new MockMessages(), payments: new MockPayments(), video: new MockVideo(), files: dbFileStore(db), google: new MockGoogle() } as Providers;
  // The migrations add the app's own recurring jobs; these tests count only their own.
  beforeAll(async () => { await db.update(t.schedules).set({ enabled: false }); });

  it("runs a due job once and not a future one", async () => {
    await enqueue(db, "noop", {}, new Date("2026-12-01T09:00:00.000Z"));
    const future = await enqueue(db, "noop", {}, new Date("2026-12-01T12:00:00.000Z"));
    expect(await runJobs(db, handlers, providers)).toMatchObject({ ran: 1, done: 1 });
    expect(await runJobs(db, handlers, providers)).toMatchObject({ ran: 0 });
    const [f] = await db.select().from(t.jobs).where(eq(t.jobs.id, future));
    expect(f.status).toBe("queued");
  });
  it("never hands the same job out twice, and takes it back after a crash", async () => {
    const id = await enqueue(db, "noop", {}, new Date("2026-12-01T09:00:00.000Z"));
    const a = await claimDue(db, clock.now());
    expect(a.map((j) => j.id)).toContain(id);
    expect((await claimDue(db, clock.now())).map((j) => j.id)).not.toContain(id); // already running
    expect((await claimDue(db, new Date(clock.now().getTime() + 10 * 60_000))).map((j) => j.id)).toContain(id); // lock expired
    await db.update(t.jobs).set({ status: "done" }).where(eq(t.jobs.id, id));
  });
  it("retries a failing job with back-off, then marks it failed", async () => {
    email.failNext = 99;
    const id = await enqueue(db, "email.send", { to: "a@x.in", subject: "Hi", text: "Hello" }, clock.now());
    for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt++) {
      expect(await runJobs(db, handlers, providers)).toMatchObject({ retried: 1 });
      const [j] = await db.select().from(t.jobs).where(eq(t.jobs.id, id));
      expect(j.status).toBe("retry");
      expect(new Date(j.runAt).getTime()).toBe(clock.now().getTime() + backoffMs(attempt));
      expect(await runJobs(db, handlers, providers)).toMatchObject({ ran: 0 }); // not due yet
      clock.advance(backoffMs(attempt));
    }
    expect(await runJobs(db, handlers, providers)).toMatchObject({ failed: 1 });
    const [j] = await db.select().from(t.jobs).where(eq(t.jobs.id, id));
    expect(j).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS });
    expect(j.lastError).toContain("down");
    expect((await db.select().from(t.emailLog).where(eq(t.emailLog.status, "failed"))).length).toBe(MAX_ATTEMPTS);
  });
  it("sends an email job and logs it", async () => {
    email.failNext = 0;
    await enqueue(db, "email.send", { to: "ok@x.in", subject: "Welcome", text: "Hi", template: "account.welcome" }, clock.now());
    await runJobs(db, handlers, providers);
    expect(email.sent.at(-1)).toMatchObject({ to: "ok@x.in", subject: "Welcome" });
    expect((await db.select().from(t.emailLog).where(eq(t.emailLog.toAddress, "ok@x.in")))[0].status).toBe("sent");
  });
  it("creates jobs from a recurring schedule", async () => {
    await db.insert(t.schedules).values({ name: "test-tick", kind: "noop", everySeconds: 60, nextRunAt: new Date(clock.now().getTime() - 1000) });
    await runJobs(db, handlers, providers);
    const [s] = await db.select().from(t.schedules).where(eq(t.schedules.name, "test-tick"));
    expect(new Date(s.nextRunAt).getTime()).toBe(clock.now().getTime() + 60_000);
    const done = rowsOf<{ n: number }>(await db.execute(sql`select count(*)::int as n from jobs where payload->>'schedule' = 'test-tick'`));
    expect(done[0].n).toBe(1);
  });
  it("fails a job with no handler instead of losing it", async () => {
    const id = await enqueue(db, "does.not.exist", {}, clock.now());
    expect(await runJobs(db, handlers, providers)).toMatchObject({ retried: 1 });
    const [j] = await db.select().from(t.jobs).where(eq(t.jobs.id, id));
    expect(j.lastError).toContain("No handler");
  });
});

describe("sample data loader", () => {
  it("loads the prototype data, with hashed passwords and intact references", async () => {
    const fresh = await createTestDb();
    const state = createSeedState();
    await seedDatabase(fresh.db, state);
    const n = async (table: Parameters<Db["select"]>[0] extends never ? never : typeof t.users) => (await fresh.db.select({ c: count() }).from(table))[0].c;
    expect(await n(t.users)).toBe(state.users.length);
    expect(await n(t.courses as never)).toBe(state.courses.length);
    expect((await fresh.db.select({ c: count() }).from(t.lessons))[0].c).toBe(state.courses.flatMap((c) => c.sections.flatMap((s) => s.lessons)).length);
    expect((await fresh.db.select({ c: count() }).from(t.orders))[0].c).toBe(state.orders.length);
    expect((await fresh.db.select({ c: count() }).from(t.enrolments))[0].c).toBe(state.enrolments.length);
    const [priya] = await fresh.db.select().from(t.users).where(eq(t.users.email, "priya@demo.shodhcoach.in"));
    expect(priya.passwordHash).toMatch(/^\$argon2/);
    expect(priya.passwordHash).not.toContain("Demo@12345");
    expect(await verify(priya.passwordHash!, "Demo@12345")).toBe(true);
    expect(await verify(priya.passwordHash!, "wrong")).toBe(false);
    const [counter] = await fresh.db.select().from(t.counters).where(eq(t.counters.name, "order"));
    expect(counter.value).toBe(state.counters.order);
    expect((await fresh.db.select().from(t.rolePermissions)).length).toBeGreaterThan(30);
    const settings = await fresh.db.select().from(t.appSettings);
    expect(settings.map((s) => s.key).sort()).toEqual(["settings", "site_content"]);
    await wipe(fresh.db);
    expect((await fresh.db.select({ c: count() }).from(t.users))[0].c).toBe(0);
    await seedDatabase(fresh.db, state); // can be loaded again after a wipe
    expect(await n(t.users)).toBe(state.users.length);
    await fresh.close();
  }, 180000);
});

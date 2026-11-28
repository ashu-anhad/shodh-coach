import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { GET as search } from "~/app/api/search/route";
import { ROLE_PERMISSIONS } from "~/data/roles";
import { handlers as auth } from "./auth/handlers";
import { setDatabase, type Db } from "./db/client";
import * as t from "./db/schema";
import { createTestDb } from "./db/testing";
import { learningHandlers } from "./learning/handlers";
import { leadHandlers } from "./leads";
import { supportHandlers } from "./support/handlers";

/** Abuse and rate-limit checks (B7): each public or spam-prone endpoint refuses with 429 once its ceiling is passed. */
let db: Db;
let close: () => Promise<void>;
beforeAll(async () => {
  const test = await createTestDb();
  db = test.db;
  close = test.close;
  setDatabase(db);
  await db.insert(t.rolePermissions).values(Object.entries(ROLE_PERMISSIONS).flatMap(([role, perms]) => perms.map((permission) => ({ role: role as never, permission }))));
}, 60000);
afterAll(async () => { setDatabase(undefined); await close(); });

const HOST = "app.example.test";
function req(method: string, path: string, opts: { body?: unknown; ip?: string; cookie?: string; csrf?: string } = {}) {
  const headers: Record<string, string> = { host: HOST, origin: `https://${HOST}`, "x-forwarded-for": opts.ip ?? "30.0.0.1" };
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.csrf) headers["x-csrf-token"] = opts.csrf;
  return new Request(`https://${HOST}${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
}
const lead = (body: unknown, ip: string) => leadHandlers.create(req("POST", "/api/leads", { body, ip }));
async function statuses(n: number, call: (i: number) => Promise<Response>) {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push((await call(i)).status);
  return out;
}

describe("public forms (/api/leads)", () => {
  it("stores contact messages and institutional enquiries, and checks the input", async () => {
    expect((await lead({ type: "contact", name: "Asha", email: "Asha@Example.in", message: "Do you run Hindi batches?" }, "31.0.0.1")).status).toBe(200);
    expect((await lead({ type: "institutional", name: "Dean", email: "dean@univ.ac.in", institution: "Univ", message: "Licences for 40 scholars" }, "31.0.0.2")).status).toBe(200);
    const rows = await db.select().from(t.leads);
    expect(rows.find((r) => r.type === "contact")).toMatchObject({ email: "asha@example.in", name: "Asha", status: "new" });
    expect(rows.find((r) => r.type === "institutional")).toMatchObject({ institution: "Univ" });
    expect((await lead({ type: "contact", name: "X", email: "not-an-email", message: "hi" }, "31.0.0.3")).status).toBe(422);
    expect((await lead({ type: "admin", email: "a@b.in" }, "31.0.0.3")).status).toBe(422);
    expect((await lead({ type: "contact", name: "", email: "a@b.in", message: "hi" }, "31.0.0.3")).status).toBe(422);
  });

  it("does not store a newsletter address twice", async () => {
    await lead({ type: "newsletter", email: "reader@example.in" }, "31.0.1.1");
    await lead({ type: "newsletter", email: "READER@example.in" }, "31.0.1.2");
    expect(await db.select().from(t.leads).where(eq(t.leads.email, "reader@example.in"))).toHaveLength(1);
  });

  it("limits one network to 10 an hour and one address to 5 a day", async () => {
    const byIp = await statuses(11, (i) => lead({ type: "newsletter", email: `ip${i}@example.in` }, "32.0.0.1"));
    expect(byIp.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(byIp[10]).toBe(429);
    const byEmail = await statuses(6, (i) => lead({ type: "contact", name: "Same", email: "same@example.in", message: `Message ${i}` }, `33.0.0.${i}`));
    expect(byEmail.slice(0, 5).every((s) => s === 200)).toBe(true);
    expect(byEmail[5]).toBe(429);
  });
});

describe("public lookups", () => {
  it("certificate checks: 30 a minute per network", async () => {
    const out = await statuses(31, () => learningHandlers.verify(req("GET", "/api/certificates/SC-NOPE", { ip: "34.0.0.1" }), { params: { no: "SC-NOPE" } }));
    expect(out.slice(0, 30).every((s) => s === 404)).toBe(true);
    expect(out[30]).toBe(429);
    expect((await learningHandlers.verify(req("GET", "/api/certificates/SC-NOPE", { ip: "34.0.0.2" }), { params: { no: "SC-NOPE" } })).status).toBe(404);
  });

  it("search: 60 a minute per network", async () => {
    const out = await statuses(61, () => search(req("GET", "/api/search?q=thesis", { ip: "35.0.0.1" })));
    expect(out.slice(0, 60).every((s) => s === 200)).toBe(true);
    expect(out[60]).toBe(429);
  });
});

describe("logged-in learners", () => {
  async function learner(email: string, ip: string) {
    const res = await auth.signup(req("POST", "/api/auth/signup", { ip, body: { fullName: "Abuse Tester", email, password: "a-long-passphrase-42", acceptTerms: true, acceptPrivacy: true, acceptIntegrity: true } }));
    expect(res.status).toBe(200);
    return { cookie: (res.headers.get("set-cookie") ?? "").split(";")[0], csrf: (await res.json()).csrfToken as string };
  }

  it("tickets: 10 an hour per learner, so a script cannot flood the support desk", async () => {
    const s = await learner("tickets.flood@example.in", "36.0.0.1");
    const out = await statuses(11, (i) => supportHandlers.createTicket(req("POST", "/api/tickets", { ...s, body: { category: "other", subject: `Help please ${i}`, message: "Please help with my access." } })));
    expect(out.slice(0, 10).every((x) => x === 200)).toBe(true);
    expect(out[10]).toBe(429);
    const other = await learner("tickets.other@example.in", "36.0.0.2");
    expect((await supportHandlers.createTicket(req("POST", "/api/tickets", { ...other, body: { category: "other", subject: "My own problem", message: "My own question here." } }))).status).toBe(200);
  });

  it("sign-ups: 10 an hour per network", async () => {
    const out = await statuses(11, (i) => auth.signup(req("POST", "/api/auth/signup", { ip: "37.0.0.1", body: { fullName: "Bulk", email: `bulk${i}@example.in`, password: "a-long-passphrase-42", acceptTerms: true, acceptPrivacy: true, acceptIntegrity: true } })));
    expect(out[10]).toBe(429);
  });

  it("OTP requests give the same reply for unknown numbers and stop after 3 per number", async () => {
    const out = await statuses(4, () => auth.otpRequest(req("POST", "/api/auth/otp/request", { ip: "38.0.0.1", body: { mobile: "9000000001" } })));
    expect(out).toEqual([200, 200, 200, 429]);
  });
});

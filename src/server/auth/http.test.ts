import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ROLE_PERMISSIONS } from "~/data/roles";
import { setDatabase } from "../db/client";
import * as t from "../db/schema";
import { createTestDb } from "../db/testing";
import { handlers } from "./handlers";

let close: () => Promise<void>;
beforeAll(async () => {
  const test = await createTestDb();
  close = test.close;
  setDatabase(test.db);
  await test.db.insert(t.rolePermissions).values(Object.entries(ROLE_PERMISSIONS).flatMap(([role, perms]) => perms.map((permission) => ({ role: role as never, permission }))));
}, 60000);
afterAll(async () => { setDatabase(undefined); await close(); });

const HOST = "app.example.test";
let ipN = 0;
function req(method: string, path: string, opts: { body?: unknown; cookie?: string; csrf?: string; origin?: string | null } = {}) {
  const headers: Record<string, string> = { host: HOST, "x-forwarded-for": `20.0.0.${++ipN}` };
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.csrf) headers["x-csrf-token"] = opts.csrf;
  if (opts.origin !== null) headers.origin = opts.origin ?? `https://${HOST}`;
  return new Request(`https://${HOST}${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
}
const cookieOf = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0];
const signup = (email: string) => handlers.signup(req("POST", "/api/auth/signup", { body: { fullName: "Http Scholar", email, password: "a-long-passphrase-42", acceptTerms: true, acceptPrivacy: true, acceptIntegrity: true } }));

describe("session cookie", () => {
  it("sets an httpOnly, SameSite cookie and never returns the password hash", async () => {
    const res = await signup("http1@example.in");
    expect(res.status).toBe(200);
    const setCookie = res.headers.get("set-cookie")!;
    expect(setCookie).toMatch(/^sc_session=/);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    const body = await res.json();
    expect(body.csrfToken).toBeTruthy();
    expect(JSON.stringify(body)).not.toMatch(/argon2|password_hash|passwordHash/);
  });
  it("knows who is logged in from the cookie, and says nobody otherwise", async () => {
    const res = await signup("http2@example.in");
    const cookie = cookieOf(res);
    const me = await (await handlers.me(req("GET", "/api/me", { cookie }))).json();
    expect(me.user.email).toBe("http2@example.in");
    expect((await (await handlers.me(req("GET", "/api/me"))).json()).user).toBeNull();
  });
});

describe("CSRF and origin protection", () => {
  it("needs the CSRF token on every change made with a session", async () => {
    const res = await signup("http3@example.in");
    const cookie = cookieOf(res);
    const { csrfToken } = await res.json();
    const profile = { fullName: "New Name", profile: { discipline: "x", status: "year_1", stageId: 1, mode: "full_time", institution: "U", methodology: "undecided", tools: [], challenges: [], goals: [] } };
    const noToken = await handlers.profile(req("PUT", "/api/me/profile", { body: profile, cookie }));
    expect(noToken.status).toBe(403);
    expect((await noToken.json()).code).toBe("csrf_invalid");
    expect((await handlers.profile(req("PUT", "/api/me/profile", { body: profile, cookie, csrf: "wrong" }))).status).toBe(403);
    const ok = await handlers.profile(req("PUT", "/api/me/profile", { body: profile, cookie, csrf: csrfToken }));
    expect(ok.status).toBe(200);
    expect((await ok.json()).user.fullName).toBe("New Name");
  });
  it("refuses a change from another site, but allows requests with no Origin (scripts, webhooks)", async () => {
    const evil = await handlers.login(req("POST", "/api/auth/login", { body: { email: "a@b.in", password: "x" }, origin: "https://evil.example" }));
    expect(evil.status).toBe(403);
    expect((await evil.json()).code).toBe("bad_origin");
    const none = await handlers.login(req("POST", "/api/auth/login", { body: { email: "a@b.in", password: "x" }, origin: null }));
    expect(none.status).toBe(401); // got as far as checking the password
  });
  it("blocks logged-out access to protected routes", async () => {
    expect((await handlers.exportData(req("GET", "/api/me/export"))).status).toBe(401);
    expect((await handlers.logout(req("POST", "/api/auth/logout", { body: {} }))).status).toBe(401);
  });
});

describe("logout and sign-in flows", () => {
  it("logout clears the cookie and ends the session", async () => {
    const res = await signup("http4@example.in");
    const cookie = cookieOf(res);
    const { csrfToken } = await res.json();
    const out = await handlers.logout(req("POST", "/api/auth/logout", { cookie, csrf: csrfToken }));
    expect(out.status).toBe(200);
    expect(out.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await (await handlers.me(req("GET", "/api/me", { cookie }))).json()).user).toBeNull();
  });
  it("lock-out is reported as 429 over HTTP", async () => {
    await signup("http5@example.in");
    let last = 0;
    for (let i = 0; i < 6; i++) last = (await handlers.login(req("POST", "/api/auth/login", { body: { email: "http5@example.in", password: "wrong-password-1" } }))).status;
    expect(last).toBe(429);
  });
  it("returns the same message for a wrong password and an unknown email", async () => {
    const a = await (await handlers.login(req("POST", "/api/auth/login", { body: { email: "http1@example.in", password: "wrong-password-1" } }))).json();
    const b = await (await handlers.login(req("POST", "/api/auth/login", { body: { email: "ghost@example.in", password: "wrong-password-1" } }))).json();
    expect(a).toEqual(b);
  });
  it("rejects bad input with a readable message", async () => {
    const res = await handlers.signup(req("POST", "/api/auth/signup", { body: { fullName: "x" } }));
    expect(res.status).toBe(422);
    expect((await res.json()).code).toBe("invalid_input");
  });
  it("hides the development outbox and the dev Google route in production", async () => {
    const prev = process.env.NODE_ENV;
    (process.env as Record<string, string>).NODE_ENV = "production";
    expect((await handlers.devOutbox(req("GET", "/api/dev/outbox"))).status).toBe(404);
    expect((await handlers.googleDev(req("POST", "/api/auth/google/dev", { body: { email: "g@example.in", name: "G" } }))).status).toBe(404);
    (process.env as Record<string, string>).NODE_ENV = prev ?? "test";
  });
});

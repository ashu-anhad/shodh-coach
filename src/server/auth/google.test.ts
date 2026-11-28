import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { ROLE_PERMISSIONS } from "~/data/roles";
import { setDatabase, type Db } from "../db/client";
import * as t from "../db/schema";
import { createTestDb } from "../db/testing";
import { LiveGoogle } from "../providers/google";
import { handlers } from "./handlers";

const CLIENT = "client-123.apps.googleusercontent.com";
const jwt = (claims: Record<string, unknown>) => `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;
const claimsFor = (nonce: string, extra: Record<string, unknown> = {}) => ({ iss: "https://accounts.google.com", aud: CLIENT, exp: Math.floor(Date.now() / 1000) + 300, nonce, sub: "g-sub-1", email: "g.scholar@example.in", email_verified: true, name: "G Scholar", ...extra });
const tokenReply = (claims: Record<string, unknown>) => new Response(JSON.stringify({ id_token: jwt(claims) }), { status: 200, headers: { "content-type": "application/json" } });

describe("LiveGoogle provider", () => {
  const cfg = { clientId: CLIENT, clientSecret: "secret", redirectUri: "https://app.test/api/auth/google/callback" };

  it("asks for the code flow with PKCE, state and nonce", () => {
    const url = new URL(new LiveGoogle(cfg).authUrl({ state: "st", nonce: "nn", codeChallenge: "cc" }));
    expect(url.origin).toBe("https://accounts.google.com");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ client_id: CLIENT, redirect_uri: cfg.redirectUri, response_type: "code", scope: "openid email profile", state: "st", nonce: "nn", code_challenge: "cc", code_challenge_method: "S256" });
  });

  it("returns the profile from a valid ID token and sends the verifier", async () => {
    const fetchFn = vi.fn(async () => tokenReply(claimsFor("nn")));
    const profile = await new LiveGoogle(cfg, fetchFn as unknown as typeof fetch).exchange({ code: "c", codeVerifier: "v", nonce: "nn" });
    expect(profile).toEqual({ sub: "g-sub-1", email: "g.scholar@example.in", name: "G Scholar", emailVerified: true });
    const body = new URLSearchParams(String((fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.get("code_verifier")).toBe("v");
    expect(body.get("grant_type")).toBe("authorization_code");
  });

  it.each([
    ["another app's token", { aud: "someone-else" }],
    ["a replayed nonce", { nonce: "other" }],
    ["an expired token", { exp: Math.floor(Date.now() / 1000) - 10 }],
    ["a foreign issuer", { iss: "https://evil.test" }],
  ])("refuses %s", async (_name, extra) => {
    const g = new LiveGoogle(cfg, (async () => tokenReply(claimsFor("nn", extra))) as unknown as typeof fetch);
    await expect(g.exchange({ code: "c", codeVerifier: "v", nonce: "nn" })).rejects.toMatchObject({ code: "google_failed" });
  });

  it("fails cleanly when Google refuses the code", async () => {
    const g = new LiveGoogle(cfg, (async () => new Response("{}", { status: 400 })) as unknown as typeof fetch);
    await expect(g.exchange({ code: "c", codeVerifier: "v", nonce: "nn" })).rejects.toMatchObject({ code: "google_failed" });
  });
});

describe("Google sign-in routes", () => {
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
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  const HOST = "app.example.test";
  const get = (path: string, cookie?: string) => new Request(`https://${HOST}${path}`, { headers: { host: HOST, ...(cookie ? { cookie } : {}) } });
  const configure = () => { vi.stubEnv("GOOGLE_CLIENT_ID", CLIENT); vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret"); vi.stubEnv("APP_URL", `https://${HOST}`); };

  /** Runs the start route and returns what the browser would carry to Google and back. */
  async function start(next?: string) {
    const res = await handlers.googleStart(get(`/api/auth/google/start${next ? `?next=${encodeURIComponent(next)}` : ""}`));
    expect(res.status).toBe(302);
    const to = new URL(res.headers.get("location")!);
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toMatch(/^sc_google=.+; Path=\/api\/auth\/google; HttpOnly; SameSite=Lax; Max-Age=600/);
    return { state: to.searchParams.get("state")!, nonce: to.searchParams.get("nonce")!, cookie: cookie.split(";")[0], to };
  }
  const callback = (query: string, cookie?: string) => handlers.googleCallback(get(`/api/auth/google/callback?${query}`, cookie));

  it("signs a new scholar up and sends them to the consent step", async () => {
    configure();
    const s = await start();
    expect(s.to.searchParams.get("redirect_uri")).toBe(`https://${HOST}/api/auth/google/callback`);
    vi.stubGlobal("fetch", async () => tokenReply(claimsFor(s.nonce)));
    const res = await callback(`code=abc&state=${s.state}`, s.cookie);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/onboarding/consent");
    const cookies = res.headers.getSetCookie();
    expect(cookies.some((c) => c.startsWith("sc_session=") && c.includes("HttpOnly"))).toBe(true);
    expect(cookies.some((c) => c.startsWith("sc_google=;") && c.includes("Max-Age=0"))).toBe(true);
  });

  it("returns an existing scholar to the page they came from, and only to this site", async () => {
    configure();
    let s = await start("/courses/thesis-writing");
    vi.stubGlobal("fetch", async () => tokenReply(claimsFor(s.nonce)));
    expect((await callback(`code=abc&state=${s.state}`, s.cookie)).headers.get("location")).toBe("/courses/thesis-writing");
    s = await start("//evil.test/phish");
    vi.stubGlobal("fetch", async () => tokenReply(claimsFor(s.nonce)));
    expect((await callback(`code=abc&state=${s.state}`, s.cookie)).headers.get("location")).toBe("/onboarding");
  });

  it("refuses a forged or replayed callback", async () => {
    configure();
    const s = await start();
    const fetchSpy = vi.fn(async () => tokenReply(claimsFor(s.nonce)));
    vi.stubGlobal("fetch", fetchSpy);
    expect((await callback(`code=abc&state=wrong`, s.cookie)).headers.get("location")).toBe("/login?error=google_failed");
    expect((await callback(`code=abc&state=${s.state}`)).headers.get("location")).toBe("/login?error=google_failed");
    expect((await callback(`error=access_denied&state=${s.state}`, s.cookie)).headers.get("location")).toBe("/login?error=google_cancelled");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("keeps blocked accounts out", async () => {
    configure();
    await db.insert(t.users).values({ email: "blocked.g@example.in", fullName: "Blocked", status: "blocked", emailVerified: true, policiesAccepted: true, notifPrefs: {}, createdAt: new Date() });
    const s = await start();
    vi.stubGlobal("fetch", async () => tokenReply(claimsFor(s.nonce, { email: "blocked.g@example.in", sub: "g-blocked" })));
    expect((await callback(`code=abc&state=${s.state}`, s.cookie)).headers.get("location")).toBe("/login?error=account_blocked");
  });

  it("falls back to the account chooser in development and says unavailable in production", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "");
    expect((await handlers.googleStart(get("/api/auth/google/start?next=%2Fdashboard"))).headers.get("location")).toBe("/login/google?next=%2Fdashboard");
    vi.stubEnv("NODE_ENV", "production");
    expect((await handlers.googleStart(get("/api/auth/google/start"))).headers.get("location")).toBe("/login?error=google_unavailable");
  });
});

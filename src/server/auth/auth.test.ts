import { and, count, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ROLE_PERMISSIONS } from "~/data/roles";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { createTestDb } from "../db/testing";
import { handlers } from "../jobs/handlers";
import { runJobs } from "../jobs/runner";
import { dbFileStore } from "../providers/files";
import { fixedClock, MockEmail, MockGoogle, MockMessages, MockPayments, MockVideo } from "../providers/mock";
import type { Providers } from "../providers/types";
import { cancelDeletion, completeOnboarding, exportData, requestDeletion, updateNotifPrefs, updateProfile } from "./account";
import { type Deps, acceptPolicies, changePassword, forgotPassword, login, loginWithGoogle, requestOtp, resendVerification, resetPassword, signup, verifyEmail, verifyOtp } from "./service";
import { ABSOLUTE_DAYS, IDLE_DAYS, MAX_SESSIONS, createSession, destroySession, destroyUserSessions, resolveSessionToken } from "./sessions";

let db: Db;
let close: () => Promise<void>;
const clock = fixedClock("2026-12-01T10:00:00.000Z");
const email = new MockEmail();
const messages = new MockMessages();
let providers: Providers;
let ipCounter = 0;
/** Each call gets its own network address unless a test names one, so the per-network limits only apply where a test is about them. */
const deps = (ip = `10.1.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`): Deps => ({ db, providers, appUrl: "http://localhost:3000", ip });
const STRONG = "a-long-passphrase-42";
let n = 0;
const newUser = (over: Partial<Parameters<typeof signup>[1]> = {}) => ({ fullName: "Test Scholar", email: `scholar${++n}@example.in`, password: STRONG, acceptTerms: true, acceptPrivacy: true, acceptIntegrity: true, marketingOptIn: false, ...over });
const flush = () => runJobs(db, handlers, providers, 50);
const lastMail = () => email.sent.at(-1)!;
const tokenFrom = (text: string) => /token=([\w-]+)/.exec(text)![1];

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  providers = { clock, email, messages, payments: new MockPayments(), video: new MockVideo(), files: dbFileStore(db), google: new MockGoogle() } as Providers;
  await db.insert(t.rolePermissions).values(Object.entries(ROLE_PERMISSIONS).flatMap(([role, perms]) => perms.map((permission) => ({ role: role as never, permission }))));
}, 60000);
afterAll(async () => { await close(); });

describe("sign-up", () => {
  it("creates an account, hashes the password, logs in and queues the verification email", async () => {
    const input = newUser();
    const r = await signup(deps(), input);
    expect(r.user).toMatchObject({ email: input.email, emailVerified: false, roles: ["learner"], policiesAccepted: true });
    expect(JSON.stringify(r.user)).not.toContain(STRONG);
    const [row] = await db.select().from(t.users).where(eq(t.users.id, r.user.id));
    expect(row.passwordHash).toMatch(/^\$argon2id/);
    expect((await resolveSessionToken(db, r.session.token, clock.now()))?.id).toBe(r.user.id);
    await flush();
    expect(lastMail()).toMatchObject({ to: input.email, subject: "Verify your email for ShodhCoach" });
    expect(lastMail().text).toContain("http://localhost:3000/verify-email?token=");
  });
  it("refuses weak passwords, missing consent, bad email and a taken email", async () => {
    await expect(signup(deps(), newUser({ password: "short" }))).rejects.toMatchObject({ code: "weak_password" });
    await expect(signup(deps(), newUser({ acceptIntegrity: false }))).rejects.toMatchObject({ code: "consent_required" });
    await expect(signup(deps(), newUser({ email: "nope" }))).rejects.toMatchObject({ code: "invalid_email" });
    const u = newUser();
    await signup(deps(), u);
    await expect(signup(deps(), { ...u, email: u.email.toUpperCase() })).rejects.toMatchObject({ code: "email_taken", status: 409 });
  });
  it("limits sign-ups per network", async () => {
    for (let i = 0; i < 10; i++) await signup(deps("9.9.9.9"), newUser());
    await expect(signup(deps("9.9.9.9"), newUser())).rejects.toMatchObject({ code: "rate_limited", status: 429 });
    await signup(deps("8.8.8.8"), newUser()); // another network is unaffected
  });
});

describe("login", () => {
  it("logs in with the right password, ignoring email case", async () => {
    const u = newUser();
    await signup(deps(), u);
    const r = await login(deps(), { email: u.email.toUpperCase(), password: STRONG });
    expect(r.user.email).toBe(u.email);
    await expect(login(deps(), { email: u.email, password: "wrong-password-1" })).rejects.toMatchObject({ code: "invalid_credentials", status: 401 });
    await expect(login(deps(), { email: "nobody@example.in", password: STRONG })).rejects.toMatchObject({ code: "invalid_credentials" });
  });
  it("locks the account after five failures, for 15 minutes, and a good login clears the count", async () => {
    const u = newUser();
    await signup(deps(), u);
    for (let i = 0; i < 4; i++) await expect(login(deps("2.2.2.2"), { email: u.email, password: "wrong-password-1" })).rejects.toMatchObject({ code: "invalid_credentials" });
    await login(deps("2.2.2.2"), { email: u.email, password: STRONG }); // success resets the counter
    for (let i = 0; i < 5; i++) await expect(login(deps("3.3.3.3"), { email: u.email, password: "wrong-password-1" })).rejects.toMatchObject({ code: "invalid_credentials" });
    await expect(login(deps("3.3.3.3"), { email: u.email, password: STRONG })).rejects.toMatchObject({ code: "account_locked", status: 429 }); // even the right password
    clock.advance(16 * 60_000);
    expect((await login(deps("3.3.3.3"), { email: u.email, password: STRONG })).user.email).toBe(u.email);
  });
  it("refuses a blocked account", async () => {
    const u = newUser();
    const r = await signup(deps(), u);
    await db.update(t.users).set({ status: "blocked" }).where(eq(t.users.id, r.user.id));
    await expect(login(deps(), { email: u.email, password: STRONG })).rejects.toMatchObject({ code: "account_blocked" });
    expect(await resolveSessionToken(db, r.session.token, clock.now())).toBeNull(); // the old session stops working too
  });
});

describe("sessions", () => {
  it("keeps only the hash, expires when idle and at the absolute limit, and signs out", async () => {
    const r = await signup(deps(), newUser());
    const [row] = await db.select().from(t.sessions).where(eq(t.sessions.userId, r.user.id));
    expect(row.id).not.toBe(r.session.token);
    expect(row.id).toHaveLength(64);
    expect(await resolveSessionToken(db, "not-a-token", clock.now())).toBeNull();
    const idle = new Date(clock.now().getTime() + (IDLE_DAYS + 1) * 86400e3);
    expect(await resolveSessionToken(db, r.session.token, idle)).toBeNull();
    await destroySession(db, r.session.token);
    expect(await resolveSessionToken(db, r.session.token, clock.now())).toBeNull();
  });
  it("slides the idle limit while in use, but never past 30 days", async () => {
    const r = await signup(deps(), newUser());
    let at = clock.now().getTime();
    for (let day = 5; day < ABSOLUTE_DAYS - 3; day += 5) { // days 5, 10 ... 25: each visit is within 7 days of the last
      at += 5 * 86400e3;
      expect(await resolveSessionToken(db, r.session.token, new Date(at))).not.toBeNull();
    }
    expect(await resolveSessionToken(db, r.session.token, new Date(clock.now().getTime() + (ABSOLUTE_DAYS + 1) * 86400e3))).toBeNull();
  });
  it("allows three sessions at once and signs out the oldest", async () => {
    const r = await signup(deps(), newUser());
    const tokens = [r.session.token];
    for (let i = 0; i < MAX_SESSIONS; i++) { clock.advance(1000); tokens.push((await createSession(db, r.user.id, {}, clock.now())).token); }
    expect(await resolveSessionToken(db, tokens[0], clock.now())).toBeNull(); // the fourth login pushed out the oldest
    expect(await resolveSessionToken(db, tokens[1], clock.now())).not.toBeNull();
    expect(await resolveSessionToken(db, tokens[3], clock.now())).not.toBeNull();
    expect((await db.select({ c: count() }).from(t.sessions).where(eq(t.sessions.userId, r.user.id)))[0].c).toBe(MAX_SESSIONS);
  });
});

describe("email verification and password reset", () => {
  it("verifies once, then the link is spent", async () => {
    await signup(deps(), newUser());
    await flush();
    const token = tokenFrom(lastMail().text);
    expect((await verifyEmail(deps(), token)).emailVerified).toBe(true);
    await expect(verifyEmail(deps(), token)).rejects.toMatchObject({ code: "invalid_token" });
    await expect(verifyEmail(deps(), "garbage")).rejects.toMatchObject({ code: "invalid_token" });
  });
  it("rejects an expired verification link and can send a new one", async () => {
    const u = newUser();
    await signup(deps(), u);
    await flush();
    const old = tokenFrom(lastMail().text);
    clock.advance(25 * 3600e3);
    await expect(verifyEmail(deps(), old)).rejects.toMatchObject({ code: "token_expired" });
    await resendVerification(deps(), u.email);
    await flush();
    expect((await verifyEmail(deps(), tokenFrom(lastMail().text))).emailVerified).toBe(true);
  });
  it("does not reveal whether an email exists", async () => {
    const before = email.sent.length;
    await resendVerification(deps(), "ghost@example.in");
    await forgotPassword(deps(), "ghost@example.in");
    await flush();
    expect(email.sent.length).toBe(before);
  });
  it("resets the password, signs out every session, and spends the link", async () => {
    const u = newUser();
    const r = await signup(deps(), u);
    await forgotPassword(deps(), u.email);
    await flush();
    const token = tokenFrom(lastMail().text);
    await expect(resetPassword(deps(), token, "short")).rejects.toMatchObject({ code: "weak_password" }); // a weak password does not use up the link
    await resetPassword(deps(), token, "brand-new-passphrase-9");
    await expect(resetPassword(deps(), token, "brand-new-passphrase-9")).rejects.toMatchObject({ code: "invalid_token" });
    expect(await resolveSessionToken(db, r.session.token, clock.now())).toBeNull();
    await expect(login(deps(), { email: u.email, password: STRONG })).rejects.toMatchObject({ code: "invalid_credentials" });
    expect((await login(deps(), { email: u.email, password: "brand-new-passphrase-9" })).user.email).toBe(u.email);
    await flush();
    expect(lastMail().subject).toBe("Your ShodhCoach password was changed");
  });
  it("changes a password with the current one and keeps only this session", async () => {
    const u = newUser();
    const a = await signup(deps(), u);
    const b = await login(deps(), { email: u.email, password: STRONG });
    await expect(changePassword(deps(), a.user.id, undefined, "wrong", "another-passphrase-7")).rejects.toMatchObject({ code: "wrong_password" });
    const sessionId = (await resolveSessionToken(db, a.session.token, clock.now()))!.sessionId;
    await changePassword(deps(), a.user.id, sessionId, STRONG, "another-passphrase-7");
    expect(await resolveSessionToken(db, a.session.token, clock.now())).not.toBeNull();
    expect(await resolveSessionToken(db, b.session.token, clock.now())).toBeNull();
  });
});

describe("mobile OTP", () => {
  const withMobile = async (mobile: string) => { const r = await signup(deps(), newUser()); await updateProfile(db, r.user.id, { fullName: "Test Scholar", mobile, profile: {} as never }); return r.user; };
  const lastCode = () => /(\d{6})/.exec(messages.sent.at(-1)!.body)![1];

  it("logs in with the code, once", async () => {
    const u = await withMobile("9820000001");
    await requestOtp(deps(), "98200 00001");
    expect(messages.sent.at(-1)).toMatchObject({ channel: "sms", to: "+919820000001" });
    const code = lastCode();
    expect((await verifyOtp(deps(), "9820000001", code)).user.id).toBe(u.id);
    await expect(verifyOtp(deps(), "9820000001", code)).rejects.toMatchObject({ code: "invalid_otp" });
  });
  it("rejects wrong codes, locks after five tries and expires", async () => {
    await withMobile("9820000002");
    await requestOtp(deps(), "9820000002");
    const code = lastCode();
    for (let i = 0; i < 5; i++) await expect(verifyOtp(deps(), "9820000002", "000000")).rejects.toMatchObject({ code: "invalid_otp" });
    await expect(verifyOtp(deps(), "9820000002", code)).rejects.toMatchObject({ code: "rate_limited" });
    await withMobile("9820000003");
    await requestOtp(deps(), "9820000003");
    const c2 = lastCode();
    clock.advance(6 * 60_000);
    await expect(verifyOtp(deps(), "9820000003", c2)).rejects.toMatchObject({ code: "invalid_otp" });
  });
  it("limits requests and handles unknown numbers", async () => {
    await expect(requestOtp(deps(), "123")).rejects.toMatchObject({ code: "invalid_mobile" });
    const smsBefore = messages.sent.length;
    await expect(requestOtp(deps(), "9000000000")).resolves.toBeUndefined(); // no hint that the number is unknown
    expect(messages.sent.length).toBe(smsBefore);
    await withMobile("9820000004");
    for (let i = 0; i < 3; i++) await requestOtp(deps(), "9820000004");
    await expect(requestOtp(deps(), "9820000004")).rejects.toMatchObject({ code: "rate_limited" });
  });
});

describe("Google sign-in and consent", () => {
  it("creates a new account that must accept the policies, and links an existing one", async () => {
    const g = await loginWithGoogle(deps(), { sub: "g1", email: "New.Person@Example.in", name: "New Person", emailVerified: true });
    expect(g).toMatchObject({ isNew: true });
    expect(g.user).toMatchObject({ policiesAccepted: false, emailVerified: true, email: "new.person@example.in" });
    const ok = await acceptPolicies(deps(), g.user.id, { terms: true, privacy: true, integrity: true, marketing: true });
    expect(ok).toMatchObject({ policiesAccepted: true, marketingOptIn: true });
    await expect(acceptPolicies(deps(), g.user.id, { terms: true, privacy: false, integrity: true, marketing: false })).rejects.toMatchObject({ code: "consent_required" });
    const again = await loginWithGoogle(deps(), { sub: "g1", email: "new.person@example.in", name: "New Person", emailVerified: true });
    expect(again).toMatchObject({ isNew: false });
    const u = newUser();
    const own = await signup(deps(), u);
    const linked = await loginWithGoogle(deps(), { sub: "g2", email: u.email, name: "Test", emailVerified: true });
    expect(linked.user).toMatchObject({ id: own.user.id, emailVerified: true });
  });
  it("refuses an email Google has not verified", async () => {
    await expect(loginWithGoogle(deps(), { sub: "g3", email: "x@example.in", name: "X", emailVerified: false })).rejects.toMatchObject({ code: "google_unverified" });
  });
});

describe("account", () => {
  const profile = { discipline: "Management", status: "year_1", stageId: 1, mode: "full_time" as const, institution: "Test University", methodology: "undecided" as const, tools: [], challenges: [], goals: ["Finish my thesis"] };
  it("completes onboarding, updates the profile and keeps mobile numbers unique", async () => {
    const a = await signup(deps(), newUser());
    const b = await signup(deps(), newUser());
    await expect(completeOnboarding(db, a.user.id, { mobile: "123", profile })).rejects.toMatchObject({ code: "invalid_mobile" });
    expect(await completeOnboarding(db, a.user.id, { mobile: "98765 43210", profile })).toMatchObject({ onboarded: true, mobile: "9876543210" });
    await expect(completeOnboarding(db, b.user.id, { mobile: "9876543210", profile })).rejects.toMatchObject({ code: "mobile_taken" });
    expect(await updateProfile(db, a.user.id, { fullName: "A. Scholar", timeZone: "Asia/Dubai", profile })).toMatchObject({ fullName: "A. Scholar", timeZone: "Asia/Dubai" });
    await expect(updateProfile(db, a.user.id, { fullName: "A", profile })).rejects.toMatchObject({ code: "name_required" });
    await expect(updateProfile(db, a.user.id, { fullName: "A. Scholar", timeZone: "Mars/Base", profile })).rejects.toMatchObject({ code: "invalid_time_zone" });
  });
  it("keeps service emails on, whatever the preferences say", async () => {
    const a = await signup(deps(), newUser());
    const prefs = { ...a.user.notifPrefs, account: { email: false, whatsapp: false, sms: false, in_app: false }, orders: { email: false, whatsapp: false, sms: false, in_app: false }, marketing: { email: true, whatsapp: false, sms: false, in_app: false } };
    const u = await updateNotifPrefs(db, a.user.id, prefs);
    expect(u.notifPrefs.account.email).toBe(true);
    expect(u.notifPrefs.orders.email).toBe(true);
    expect(u.marketingOptIn).toBe(true);
  });
  it("exports data without the password, and starts and cancels deletion", async () => {
    const a = await signup(deps(), newUser());
    const data = await exportData(db, a.user.id);
    expect(JSON.stringify(data)).not.toMatch(/argon2|passwordHash|password_hash/i);
    expect(data.account.email).toBe(a.user.email);
    expect((await requestDeletion(db, a.user.id, clock.now())).deletionRequestedAt).toBeTruthy();
    expect((await db.select().from(t.auditLog).where(and(eq(t.auditLog.action, "account.deletion_requested"))))[0]).toBeTruthy();
    expect((await cancelDeletion(db, a.user.id)).deletionRequestedAt).toBeUndefined();
  });
  it("signs out every device", async () => {
    const a = await signup(deps(), newUser());
    const b = await login(deps(), { email: a.user.email, password: STRONG });
    await destroyUserSessions(db, a.user.id);
    expect(await resolveSessionToken(db, a.session.token, clock.now())).toBeNull();
    expect(await resolveSessionToken(db, b.session.token, clock.now())).toBeNull();
  });
});

import { and, eq, isNull, sql } from "drizzle-orm";

import { AppError } from "~/lib/errors";
import { passwordProblem } from "~/lib/password";
import type { NotifPrefs } from "~/lib/types";
import type { Db } from "../db/client";
import { authTokens, users } from "../db/schema";
import { enqueue } from "../jobs/runner";
import type { Providers } from "../providers/types";
import { randomCode, randomToken, sha256 } from "./crypto";
import { hashPassword, verifyPassword } from "./passwords";
import { clear, hit, limit, peek } from "./rate";
import { createSession, destroyUserSessions } from "./sessions";
import { toUserDto, type UserRow } from "./users";

export interface Deps {
  db: Db;
  providers: Providers;
  appUrl: string;
  ip?: string;
  userAgent?: string;
}
export interface Authed {
  user: ReturnType<typeof toUserDto>;
  session: { token: string; csrfToken: string; expiresAt: Date };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const normalise = (email: string) => email.trim().toLowerCase();
const HOUR = 3600;
const LOGIN_WINDOW = 15 * 60;
const LOGIN_MAX_FAILS = 5;
const TOKEN_TTL = { verify_email: 24 * 3600e3, reset_password: 3600e3, otp: 5 * 60e3 } as const;

export const defaultNotifPrefs = (): NotifPrefs => {
  const on = { email: true, whatsapp: false, sms: false, in_app: true };
  return { account: { ...on }, orders: { ...on }, learning: { ...on }, live: { ...on, whatsapp: true }, mentoring: { ...on }, support: { ...on }, marketing: { email: false, whatsapp: false, sms: false, in_app: false } };
};

const email = (d: Deps, to: string, subject: string, text: string, template: string) => enqueue(d.db, "email.send", { to, subject, text, template }, d.providers.clock.now());

async function newToken(d: Deps, userId: string, kind: keyof typeof TOKEN_TTL, plain = randomToken()) {
  const now = d.providers.clock.now();
  await d.db.insert(authTokens).values({ token: sha256(plain), userId, kind, expiresAt: new Date(now.getTime() + TOKEN_TTL[kind]) });
  return plain;
}

/** Looks a one-time token up, checks it is unused and in date, and burns it. A token works once. */
async function consumeToken(d: Deps, plain: string, kind: keyof typeof TOKEN_TTL) {
  const now = d.providers.clock.now();
  const hashed = sha256(plain);
  const [row] = await d.db.update(authTokens).set({ usedAt: now }).where(and(eq(authTokens.token, hashed), eq(authTokens.kind, kind), isNull(authTokens.usedAt))).returning();
  if (!row) throw new AppError("invalid_token", "This link isn't valid. Request a new one.", 400);
  if (row.expiresAt <= now) throw new AppError("token_expired", "This link has expired. Request a new one.", 400);
  return row;
}

async function start(d: Deps, user: UserRow): Promise<Authed> {
  const session = await createSession(d.db, user.id, { ip: d.ip, userAgent: d.userAgent }, d.providers.clock.now());
  return { user: toUserDto({ ...user, lastLoginAt: d.providers.clock.now() }), session };
}

// ---- Sign-up and login ----

export interface SignupInput { fullName: string; email: string; password: string; acceptTerms: boolean; acceptPrivacy: boolean; acceptIntegrity: boolean; marketingOptIn: boolean }

export async function signup(d: Deps, input: SignupInput): Promise<Authed> {
  const now = d.providers.clock.now();
  await limit(d.db, `signup:ip:${d.ip ?? "unknown"}`, 10, HOUR, now, "Too many sign-ups from this network. Please try again later.");
  if (!(input.acceptTerms && input.acceptPrivacy && input.acceptIntegrity)) throw new AppError("consent_required", "Accept the Terms, the Privacy Policy and the Academic Integrity Policy to continue.", 422);
  const mail = normalise(input.email);
  if (!EMAIL.test(mail)) throw new AppError("invalid_email", "Enter a valid email address.", 422);
  const name = input.fullName.trim();
  if (name.length < 2) throw new AppError("name_required", "Enter your name.", 422);
  const problem = passwordProblem(input.password, mail);
  if (problem) throw new AppError("weak_password", problem, 422);
  const prefs = defaultNotifPrefs();
  prefs.marketing.email = input.marketingOptIn;
  let row: UserRow;
  try {
    [row] = await d.db.insert(users).values({ email: mail, passwordHash: await hashPassword(input.password), fullName: name, policiesAccepted: true, marketingOptIn: input.marketingOptIn, notifPrefs: prefs, createdAt: now }).returning();
  } catch (e) {
    if (/unique|duplicate/i.test(e instanceof Error ? `${e.message} ${(e as { cause?: Error }).cause?.message ?? ""}` : "")) throw new AppError("email_taken", "An account with this email already exists.", 409);
    throw e;
  }
  const token = await newToken(d, row.id, "verify_email");
  await email(d, mail, "Verify your email for ShodhCoach", `Hi ${name},\n\nConfirm your email address to start buying courses. This link works for 24 hours:\n${d.appUrl}/verify-email?token=${token}`, "account.verify_email");
  return start(d, row);
}

export async function login(d: Deps, input: { email: string; password: string }): Promise<Authed> {
  const now = d.providers.clock.now();
  const mail = normalise(input.email);
  const emailKey = `login:email:${mail}`;
  const ipKey = `login:ip:${d.ip ?? "unknown"}`;
  if ((await peek(d.db, emailKey, LOGIN_WINDOW, now)) >= LOGIN_MAX_FAILS || (await peek(d.db, ipKey, LOGIN_WINDOW, now)) >= LOGIN_MAX_FAILS * 6) {
    throw new AppError("account_locked", "Too many failed attempts. Try again in 15 minutes, or reset your password.", 429);
  }
  const [user] = await d.db.select().from(users).where(sql`lower(${users.email}) = ${mail}`).limit(1);
  const ok = await verifyPassword(user?.passwordHash, input.password);
  if (!user || !ok) {
    await hit(d.db, emailKey, LOGIN_WINDOW, now);
    await hit(d.db, ipKey, LOGIN_WINDOW, now);
    // One message for "no such email" and "wrong password", so emails cannot be probed.
    throw new AppError("invalid_credentials", "Email or password is incorrect.", 401);
  }
  if (user.status === "blocked") throw new AppError("account_blocked", "Your account is blocked. Contact support.", 403);
  await clear(d.db, emailKey);
  return start(d, user);
}

// ---- Email verification and password reset ----

export async function verifyEmail(d: Deps, token: string) {
  const row = await consumeToken(d, token, "verify_email");
  const [user] = await d.db.update(users).set({ emailVerified: true }).where(eq(users.id, row.userId)).returning();
  return toUserDto(user);
}

/** Always succeeds from the caller's point of view, so it cannot reveal which emails exist. */
export async function resendVerification(d: Deps, address: string) {
  const mail = normalise(address);
  await limit(d.db, `verify:email:${mail}`, 3, HOUR, d.providers.clock.now(), "Too many requests. Please wait before asking again.");
  const [user] = await d.db.select().from(users).where(sql`lower(${users.email}) = ${mail}`).limit(1);
  if (!user || user.emailVerified) return;
  const token = await newToken(d, user.id, "verify_email");
  await email(d, user.email, "Verify your email for ShodhCoach", `Hi ${user.fullName},\n\nConfirm your email address:\n${d.appUrl}/verify-email?token=${token}`, "account.verify_email");
}

export async function forgotPassword(d: Deps, address: string) {
  const mail = normalise(address);
  const now = d.providers.clock.now();
  await limit(d.db, `reset:email:${mail}`, 3, HOUR, now, "Too many requests. Please wait before asking again.");
  await limit(d.db, `reset:ip:${d.ip ?? "unknown"}`, 10, HOUR, now, "Too many requests. Please wait before asking again.");
  const [user] = await d.db.select().from(users).where(sql`lower(${users.email}) = ${mail}`).limit(1);
  if (!user) return;
  const token = await newToken(d, user.id, "reset_password");
  await email(d, user.email, "Reset your ShodhCoach password", `Hi ${user.fullName},\n\nChoose a new password. This link works for 1 hour. If you didn't ask for it, ignore this email.\n${d.appUrl}/reset-password?token=${token}`, "account.reset_password");
}

export async function resetPassword(d: Deps, token: string, newPassword: string) {
  const hashed = sha256(token);
  const [peekRow] = await d.db.select().from(authTokens).where(and(eq(authTokens.token, hashed), eq(authTokens.kind, "reset_password"), isNull(authTokens.usedAt))).limit(1);
  if (!peekRow) throw new AppError("invalid_token", "This link isn't valid. Request a new one.", 400);
  const [user] = await d.db.select().from(users).where(eq(users.id, peekRow.userId)).limit(1);
  const problem = passwordProblem(newPassword, user?.email);
  if (problem) throw new AppError("weak_password", problem, 422); // a weak password does not use up the link
  const row = await consumeToken(d, token, "reset_password");
  await d.db.update(users).set({ passwordHash: await hashPassword(newPassword) }).where(eq(users.id, row.userId));
  await destroyUserSessions(d.db, row.userId); // anyone who had the old password is signed out
  await clear(d.db, `login:email:${normalise(user.email)}`);
  await email(d, user.email, "Your ShodhCoach password was changed", "If this wasn't you, reset your password again and contact support.", "account.password_changed");
}

export async function changePassword(d: Deps, userId: string, keepSessionId: string | undefined, current: string, next: string) {
  const [user] = await d.db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user || !(await verifyPassword(user.passwordHash, current))) throw new AppError("wrong_password", "Your current password is incorrect.", 403);
  const problem = passwordProblem(next, user.email);
  if (problem) throw new AppError("weak_password", problem, 422);
  await d.db.update(users).set({ passwordHash: await hashPassword(next) }).where(eq(users.id, userId));
  await destroyUserSessions(d.db, userId, keepSessionId);
  await email(d, user.email, "Your ShodhCoach password was changed", "If this wasn't you, reset your password straight away and contact support.", "account.password_changed");
}

// ---- Mobile OTP ----

const digits = (mobile: string) => mobile.replace(/\D/g, "").slice(-10);

export async function requestOtp(d: Deps, mobile: string) {
  const num = digits(mobile);
  if (num.length !== 10) throw new AppError("invalid_mobile", "Enter a 10-digit mobile number.", 422);
  const now = d.providers.clock.now();
  await limit(d.db, `otp:send:${num}`, 3, HOUR, now, "Too many codes requested. Try again in an hour.");
  await limit(d.db, `otp:ip:${d.ip ?? "unknown"}`, 10, HOUR, now, "Too many codes requested from this network.");
  const [user] = await d.db.select().from(users).where(eq(users.mobile, num)).limit(1);
  if (!user) throw new AppError("mobile_not_found", "No account uses this mobile number. Sign up first.", 404);
  const code = randomCode();
  await clear(d.db, `otp:verify:${num}`);
  await d.db.insert(authTokens).values({ token: sha256(`otp:${num}:${code}`), userId: user.id, kind: "otp", expiresAt: new Date(now.getTime() + TOKEN_TTL.otp) });
  await d.providers.messages.sendSms(`+91${num}`, `Your ShodhCoach OTP is ${code}. It is valid for 5 minutes. Do not share it.`);
}

export async function verifyOtp(d: Deps, mobile: string, code: string): Promise<Authed> {
  const num = digits(mobile);
  const now = d.providers.clock.now();
  if ((await hit(d.db, `otp:verify:${num}`, 600, now)) > 5) throw new AppError("rate_limited", "Too many wrong codes. Request a new one.", 429);
  const [row] = await d.db.update(authTokens).set({ usedAt: now }).where(and(eq(authTokens.token, sha256(`otp:${num}:${code.trim()}`)), eq(authTokens.kind, "otp"), isNull(authTokens.usedAt))).returning();
  if (!row || row.expiresAt <= now) throw new AppError("invalid_otp", "That code is incorrect or has expired.", 400);
  const [user] = await d.db.select().from(users).where(eq(users.id, row.userId)).limit(1);
  if (user.status === "blocked") throw new AppError("account_blocked", "Your account is blocked. Contact support.", 403);
  await clear(d.db, `otp:verify:${num}`);
  return start(d, user);
}

// ---- Google sign-in and consent ----

export interface GoogleProfile { sub: string; email: string; name: string; emailVerified: boolean }

/** Links an existing account by email or creates one that still has to accept the policies (FR-AUTH-06). */
export async function loginWithGoogle(d: Deps, profile: GoogleProfile): Promise<Authed & { isNew: boolean }> {
  if (!profile.emailVerified) throw new AppError("google_unverified", "Google has not verified this email address.", 403);
  const mail = normalise(profile.email);
  const [existing] = await d.db.select().from(users).where(sql`lower(${users.email}) = ${mail}`).limit(1);
  if (existing) {
    if (existing.status === "blocked") throw new AppError("account_blocked", "Your account is blocked. Contact support.", 403);
    const [row] = await d.db.update(users).set({ emailVerified: true }).where(eq(users.id, existing.id)).returning();
    return { ...(await start(d, row)), isNew: false };
  }
  const [row] = await d.db.insert(users).values({ email: mail, fullName: profile.name, emailVerified: true, policiesAccepted: false, notifPrefs: defaultNotifPrefs(), createdAt: d.providers.clock.now() }).returning();
  return { ...(await start(d, row)), isNew: true };
}

export async function acceptPolicies(d: Deps, userId: string, input: { terms: boolean; privacy: boolean; integrity: boolean; marketing: boolean }) {
  if (!(input.terms && input.privacy && input.integrity)) throw new AppError("consent_required", "Accept the Terms, the Privacy Policy and the Academic Integrity Policy to continue.", 422);
  const [user] = await d.db.select().from(users).where(eq(users.id, userId)).limit(1);
  const prefs = { ...(user.notifPrefs as NotifPrefs), marketing: { ...(user.notifPrefs as NotifPrefs).marketing, email: input.marketing } };
  const [row] = await d.db.update(users).set({ policiesAccepted: true, marketingOptIn: input.marketing, notifPrefs: prefs }).where(eq(users.id, userId)).returning();
  return toUserDto(row);
}

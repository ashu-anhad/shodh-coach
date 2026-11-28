import { defaultNotifPrefs } from "~/data/people";
import { passwordProblem } from "../password";
import { mutate, store } from "../store";
import type { AppState, User } from "../types";
import { adoptUser, api, setCsrf, startedSession } from "../api/client";
import { API_MODE } from "../api/mode";
import { AppError, delay, nowIso, uid } from "./base";

const normalise = (email: string) => email.trim().toLowerCase();
const findByEmail = (s: AppState, email: string) => s.users.find((u) => u.email.toLowerCase() === normalise(email));

/** Writes to the prototype mailbox (/dev/mailbox) instead of sending real email. */
function sendMail(draft: AppState, to: string, subject: string, body: string, link?: string) {
  draft.mailbox.unshift({ id: uid("m"), to, subject, body, link, createdAt: nowIso() });
}

function adoptAnonymousCart(draft: AppState, userId: string) {
  const anon = draft.carts.anon ?? [];
  if (!anon.length) return;
  const mine = draft.carts[userId] ?? [];
  for (const item of anon) if (!mine.some((m) => m.type === item.type && m.id === item.id)) mine.push(item);
  draft.carts[userId] = mine;
  delete draft.carts.anon;
}

function startSession(draft: AppState, userId: string) {
  draft.sessionUserId = userId;
  const user = draft.users.find((u) => u.id === userId);
  if (user) user.lastLoginAt = nowIso();
  adoptAnonymousCart(draft, userId);
}

export async function login(email: string, password: string): Promise<User> {
  if (API_MODE) return startedSession(await api<{ user: User; csrfToken: string }>("POST", "/api/auth/login", { email, password }));
  await delay();
  const user = findByEmail(store.getState(), email);
  // One message for "no such email" and "wrong password", so emails can't be probed.
  if (!user || user.password !== password) throw new AppError("invalid_credentials", "Email or password is incorrect.", 401);
  if (user.status === "blocked") throw new AppError("account_blocked", "Your account is blocked. Contact support.", 403);
  mutate((d) => startSession(d, user.id));
  return user;
}

export interface SignupInput {
  fullName: string;
  email: string;
  password: string;
  acceptTerms: boolean;
  acceptPrivacy: boolean;
  acceptIntegrity: boolean;
  marketingOptIn: boolean;
}

export async function signup(input: SignupInput): Promise<User> {
  if (API_MODE) return startedSession(await api<{ user: User; csrfToken: string }>("POST", "/api/auth/signup", input));
  await delay();
  if (!(input.acceptTerms && input.acceptPrivacy && input.acceptIntegrity)) {
    throw new AppError("consent_required", "Accept the Terms, the Privacy Policy and the Academic Integrity Policy to continue.", 422);
  }
  const problem = passwordProblem(input.password, input.email);
  if (problem) throw new AppError("weak_password", problem, 422);
  if (findByEmail(store.getState(), input.email)) throw new AppError("email_taken", "An account with this email already exists.", 409);

  const user: User = {
    id: uid("u"), email: normalise(input.email), password: input.password, fullName: input.fullName.trim(),
    roles: ["learner"], status: "active", emailVerified: false, onboarded: false, policiesAccepted: true,
    marketingOptIn: input.marketingOptIn, createdAt: nowIso(), notifPrefs: defaultNotifPrefs(),
  };
  user.notifPrefs.marketing.email = input.marketingOptIn;
  mutate((d) => {
    d.users.push(user);
    const token = uid("verify");
    d.tokens.push({ token, userId: user.id, kind: "verify_email", expiresAt: new Date(Date.now() + 24 * 3600e3).toISOString() });
    sendMail(d, user.email, "Verify your email for ShodhCoach",
      `Hi ${user.fullName},\n\nConfirm your email address to start buying courses. This link works for 24 hours.`, `/verify-email?token=${token}`);
    startSession(d, user.id);
  });
  return user;
}

export async function logout(): Promise<void> {
  if (API_MODE) { await api("POST", "/api/auth/logout", {}).catch(() => undefined); setCsrf(null); adoptUser(null); return; }
  await delay(80);
  mutate((d) => {
    d.sessionUserId = null;
  });
}

export async function verifyEmail(token: string): Promise<User> {
  if (API_MODE) { const r = await api<{ user: User }>("POST", "/api/auth/verify-email", { token }); const cur = store.getState().sessionUserId; if (cur === r.user.id) adoptUser(r.user); return r.user; }
  await delay();
  const record = store.getState().tokens.find((t) => t.token === token && t.kind === "verify_email");
  if (!record || record.usedAt) throw new AppError("invalid_token", "This link isn't valid. Request a new one.", 400);
  if (new Date(record.expiresAt) < new Date()) throw new AppError("token_expired", "This link has expired. Request a new one.", 400);
  mutate((d) => {
    const t = d.tokens.find((x) => x.token === token);
    if (t) t.usedAt = nowIso();
    const u = d.users.find((x) => x.id === record.userId);
    if (u) u.emailVerified = true;
  });
  return store.getState().users.find((u) => u.id === record.userId)!;
}

/** Always succeeds from the caller's point of view, so it can't reveal which emails exist. */
export async function resendVerification(email: string): Promise<void> {
  if (API_MODE) { await api("POST", "/api/auth/resend-verification", { email }); return; }
  await delay();
  mutate((d) => {
    const user = findByEmail(d, email);
    if (!user || user.emailVerified) return;
    const token = uid("verify");
    d.tokens.push({ token, userId: user.id, kind: "verify_email", expiresAt: new Date(Date.now() + 24 * 3600e3).toISOString() });
    sendMail(d, user.email, "Verify your email for ShodhCoach", `Hi ${user.fullName},\n\nConfirm your email address.`, `/verify-email?token=${token}`);
  });
}

export async function forgotPassword(email: string): Promise<void> {
  if (API_MODE) { await api("POST", "/api/auth/forgot-password", { email }); return; }
  await delay();
  mutate((d) => {
    const user = findByEmail(d, email);
    if (!user) return;
    const token = uid("reset");
    d.tokens.push({ token, userId: user.id, kind: "reset_password", expiresAt: new Date(Date.now() + 3600e3).toISOString() });
    sendMail(d, user.email, "Reset your ShodhCoach password",
      `Hi ${user.fullName},\n\nChoose a new password. This link works for 1 hour. If you didn't ask for it, ignore this email.`, `/reset-password?token=${token}`);
  });
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
  if (API_MODE) { await api("POST", "/api/auth/reset-password", { token, password: newPassword }); return; }
  await delay();
  const record = store.getState().tokens.find((t) => t.token === token && t.kind === "reset_password");
  if (!record || record.usedAt) throw new AppError("invalid_token", "This link isn't valid. Request a new one.", 400);
  if (new Date(record.expiresAt) < new Date()) throw new AppError("token_expired", "This link has expired. Request a new one.", 400);
  const user = store.getState().users.find((u) => u.id === record.userId);
  const problem = passwordProblem(newPassword, user?.email);
  if (problem) throw new AppError("weak_password", problem, 422); // a weak password doesn't use up the link
  mutate((d) => {
    const t = d.tokens.find((x) => x.token === token);
    if (t) t.usedAt = nowIso();
    const u = d.users.find((x) => x.id === record.userId);
    if (u) u.password = newPassword;
  });
}

/** Mobile OTP login (FR-AUTH-03). The "SMS" lands in the prototype mailbox. */
export async function requestOtp(mobile: string): Promise<void> {
  if (API_MODE) { await api("POST", "/api/auth/otp/request", { mobile }); return; }
  await delay();
  const digits = mobile.replace(/\D/g, "").slice(-10);
  if (digits.length !== 10) throw new AppError("invalid_mobile", "Enter a 10-digit mobile number.", 422);
  const user = store.getState().users.find((u) => u.mobile === digits);
  if (!user) throw new AppError("mobile_not_found", "No account uses this mobile number. Sign up first.", 404);
  const code = String(100000 + Math.floor(Math.random() * 900000));
  mutate((d) => {
    d.tokens.push({ token: `${digits}:${code}`, userId: user.id, kind: "otp", expiresAt: new Date(Date.now() + 5 * 60e3).toISOString() });
    sendMail(d, `SMS to +91 ${digits}`, "Your ShodhCoach OTP", `Your OTP is ${code}. It is valid for 5 minutes. Do not share it.`);
  });
}

export async function verifyOtp(mobile: string, code: string): Promise<User> {
  if (API_MODE) return startedSession(await api<{ user: User; csrfToken: string }>("POST", "/api/auth/otp/verify", { mobile, code }));
  await delay();
  const digits = mobile.replace(/\D/g, "").slice(-10);
  const record = store.getState().tokens.find((t) => t.kind === "otp" && t.token === `${digits}:${code.trim()}` && !t.usedAt);
  if (!record || new Date(record.expiresAt) < new Date()) throw new AppError("invalid_otp", "That code is incorrect or has expired.", 400);
  mutate((d) => {
    const t = d.tokens.find((x) => x.token === record.token);
    if (t) t.usedAt = nowIso();
    startSession(d, record.userId);
  });
  return store.getState().users.find((u) => u.id === record.userId)!;
}

export interface GoogleProfile {
  sub: string;
  email: string;
  name: string;
}

/** Mock "Sign in with Google": links an existing account by email, or creates one that still needs to accept the policies. */
export async function loginWithGoogle(profile: GoogleProfile): Promise<{ user: User; isNew: boolean }> {
  if (API_MODE) { const r = await api<{ user: User; csrfToken: string; isNew: boolean }>("POST", "/api/auth/google/dev", { email: profile.email, name: profile.name }); return { user: startedSession(r), isNew: r.isNew }; }
  await delay(300);
  const existing = findByEmail(store.getState(), profile.email);
  if (existing) {
    if (existing.status === "blocked") throw new AppError("account_blocked", "Your account is blocked. Contact support.", 403);
    mutate((d) => {
      const u = d.users.find((x) => x.id === existing.id);
      if (u) u.emailVerified = true;
      startSession(d, existing.id);
    });
    return { user: existing, isNew: false };
  }
  const user: User = {
    id: uid("u"), email: normalise(profile.email), password: "", fullName: profile.name, roles: ["learner"], status: "active",
    emailVerified: true, onboarded: false, policiesAccepted: false, marketingOptIn: false, createdAt: nowIso(), notifPrefs: defaultNotifPrefs(),
  };
  mutate((d) => {
    d.users.push(user);
    startSession(d, user.id);
  });
  return { user, isNew: true };
}

/** New Google users accept the policies on a consent screen before continuing (FR-AUTH-06). */
export async function acceptPolicies(input: { terms: boolean; privacy: boolean; integrity: boolean; marketing: boolean }): Promise<void> {
  if (API_MODE) { adoptUser((await api<{ user: User }>("POST", "/api/auth/accept-policies", input)).user); return; }
  await delay();
  if (!(input.terms && input.privacy && input.integrity)) {
    throw new AppError("consent_required", "Accept the Terms, the Privacy Policy and the Academic Integrity Policy to continue.", 422);
  }
  mutate((d) => {
    const u = d.users.find((x) => x.id === d.sessionUserId);
    if (!u) return;
    u.policiesAccepted = true;
    u.marketingOptIn = input.marketing;
    u.notifPrefs.marketing.email = input.marketing;
  });
}

/** Prototype only: jump straight into a demo account without a password. */
export function switchAccount(userId: string | null) {
  if (API_MODE) return; // demo accounts only exist in demo mode
  mutate((d) => {
    if (userId) startSession(d, userId);
    else d.sessionUserId = null;
  });
}

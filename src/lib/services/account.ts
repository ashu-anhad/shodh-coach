import { passwordProblem } from "../password";
import { mutate, store } from "../store";
import type { NotifPrefs, ScholarProfile, User } from "../types";
import { adoptUser, api } from "../api/client";
import { API_MODE } from "../api/mode";
import { AppError, delay, nowIso, uid } from "./base";

function me(): User {
  const s = store.getState();
  const user = s.users.find((u) => u.id === s.sessionUserId);
  if (!user) throw new AppError("unauthenticated", "Log in to continue.", 401);
  return user;
}

export interface OnboardingInput {
  mobile?: string;
  profile: ScholarProfile;
}

/** Finishes the four-step questionnaire (FR-PROF-01). The stage comes from the PhD status answer. */
export async function completeOnboarding(input: OnboardingInput): Promise<void> {
  if (API_MODE) { adoptUser((await api<{ user: User }>("POST", "/api/me/onboarding", input)).user); return; }
  await delay();
  const user = me();
  const digits = input.mobile?.replace(/\D/g, "").slice(-10);
  if (input.mobile && digits?.length !== 10) throw new AppError("invalid_mobile", "Enter a 10-digit mobile number.", 422);
  mutate((d) => {
    const u = d.users.find((x) => x.id === user.id);
    if (!u) return;
    u.profile = input.profile;
    if (digits) u.mobile = digits;
    u.onboarded = true;
  });
}

export interface ProfileUpdate {
  fullName: string;
  mobile?: string;
  timeZone?: string;
  profile: ScholarProfile;
}

export async function updateProfile(input: ProfileUpdate): Promise<void> {
  if (API_MODE) { adoptUser((await api<{ user: User }>("PUT", "/api/me/profile", input)).user); return; }
  await delay();
  const user = me();
  const name = input.fullName.trim();
  if (name.length < 2) throw new AppError("name_required", "Enter your name.", 422);
  const digits = input.mobile?.replace(/\D/g, "").slice(-10);
  if (input.mobile && digits?.length !== 10) throw new AppError("invalid_mobile", "Enter a 10-digit mobile number.", 422);
  mutate((d) => {
    const u = d.users.find((x) => x.id === user.id);
    if (!u) return;
    u.fullName = name;
    u.mobile = digits || undefined;
    u.timeZone = input.timeZone || undefined;
    u.profile = input.profile;
  });
}

/** Change stage on the personal roadmap (FR-PROF-03). */
export async function setStage(stageId: number): Promise<void> {
  if (API_MODE) { const u = me(); if (u.profile) adoptUser((await api<{ user: User }>("PUT", "/api/me/profile", { fullName: u.fullName, mobile: u.mobile, timeZone: u.timeZone, profile: { ...u.profile, stageId } })).user); return; }
  await delay(120);
  const user = me();
  mutate((d) => {
    const u = d.users.find((x) => x.id === user.id);
    if (u?.profile) u.profile.stageId = stageId;
  });
}

export async function changePassword(current: string, next: string): Promise<void> {
  if (API_MODE) { await api("POST", "/api/me/password", { current, next }); return; }
  await delay();
  const user = me();
  if (user.password !== current) throw new AppError("wrong_password", "Your current password is incorrect.", 403);
  const problem = passwordProblem(next, user.email);
  if (problem) throw new AppError("weak_password", problem, 422);
  mutate((d) => {
    const u = d.users.find((x) => x.id === user.id);
    if (u) u.password = next;
    d.mailbox.unshift({ id: uid("m"), to: user.email, createdAt: nowIso(), subject: "Your ShodhCoach password was changed", body: "If this wasn't you, reset your password straight away and contact support." });
  });
}

export async function updateNotifPrefs(prefs: NotifPrefs): Promise<void> {
  if (API_MODE) { adoptUser((await api<{ user: User }>("PUT", "/api/me/notification-prefs", prefs)).user); return; }
  await delay(150);
  const user = me();
  mutate((d) => {
    const u = d.users.find((x) => x.id === user.id);
    if (u) {
      u.notifPrefs = prefs;
      u.marketingOptIn = prefs.marketing.email || prefs.marketing.whatsapp || prefs.marketing.sms;
    }
  });
}

export function markNotificationRead(id: string) {
  if (API_MODE) void api("POST", "/api/me/notifications/read", { ids: [id] }).catch(() => undefined);
  mutate((d) => {
    const n = d.notifications.find((x) => x.id === id);
    if (n) n.read = true;
  });
}

export function markAllNotificationsRead() {
  if (API_MODE) void api("POST", "/api/me/notifications/read", {}).catch(() => undefined);
  mutate((d) => {
    for (const n of d.notifications) if (n.userId === d.sessionUserId) n.read = true;
  });
}

/** Personal data download (FR-AUTH-10). The real version is a background job; the prototype returns it at once. */
export async function exportMyData(): Promise<{ filename: string; json: string }> {
  if (API_MODE) return { filename: "my-shodhcoach-data.json", json: JSON.stringify(await api("GET", "/api/me/export"), null, 2) };
  await delay(400);
  const user = me();
  const s = store.getState();
  const { password: _password, ...account } = user;
  void _password;
  const data = {
    exportedAt: nowIso(),
    account,
    orders: s.orders.filter((o) => o.userId === user.id),
    enrolments: s.enrolments.filter((e) => e.userId === user.id),
    progress: s.progress.filter((p) => p.userId === user.id),
    certificates: s.certificates.filter((c) => c.userId === user.id),
    sessionRegistrations: s.registrations.filter((r) => r.userId === user.id),
    notifications: s.notifications.filter((n) => n.userId === user.id),
  };
  return { filename: "my-shodhcoach-data.json", json: JSON.stringify(data, null, 2) };
}

/** Deletion request (FR-AUTH-11): a 30-day grace period during which it can be cancelled. */
export async function requestDeletion(): Promise<void> {
  if (API_MODE) { adoptUser((await api<{ user: User }>("POST", "/api/me/deletion", {})).user); return; }
  await delay();
  const user = me();
  mutate((d) => {
    const u = d.users.find((x) => x.id === user.id);
    if (u) u.deletionRequestedAt = nowIso();
    d.audit.unshift({ id: uid("a"), actorId: user.id, action: "account.deletion_requested", entity: user.id, detail: "Learner asked to delete their account", createdAt: nowIso() });
    d.mailbox.unshift({ id: uid("m"), to: user.email, createdAt: nowIso(), subject: "We received your account deletion request", body: "Your account will be deleted in 30 days. You can cancel this from Account, Privacy until then." });
  });
}

export async function cancelDeletion(): Promise<void> {
  if (API_MODE) { adoptUser((await api<{ user: User }>("DELETE", "/api/me/deletion")).user); return; }
  await delay(150);
  const user = me();
  mutate((d) => {
    const u = d.users.find((x) => x.id === user.id);
    if (u) u.deletionRequestedAt = undefined;
  });
}

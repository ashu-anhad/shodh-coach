import { eq } from "drizzle-orm";

import { AppError } from "~/lib/errors";
import type { NotifPrefs, ScholarProfile } from "~/lib/types";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { recordAudit } from "../audit";
import { destroyUserSessions } from "./sessions";
import { toUserDto } from "./users";

const digits = (mobile?: string) => mobile?.replace(/\D/g, "").slice(-10);

function checkMobile(mobile?: string) {
  const m = digits(mobile);
  if (mobile && m?.length !== 10) throw new AppError("invalid_mobile", "Enter a 10-digit mobile number.", 422);
  return m || null;
}

async function saveMobile(db: Db, userId: string, mobile: string | null, patch: Record<string, unknown>) {
  try {
    const [row] = await db.update(t.users).set({ ...patch, ...(mobile !== undefined ? { mobile } : {}) }).where(eq(t.users.id, userId)).returning();
    return toUserDto(row);
  } catch (e) {
    if (/unique|duplicate/i.test(e instanceof Error ? `${e.message} ${(e as { cause?: Error }).cause?.message ?? ""}` : "")) throw new AppError("mobile_taken", "Another account already uses this mobile number.", 409);
    throw e;
  }
}

/** Finishes the questionnaire (FR-PROF-01). */
export async function completeOnboarding(db: Db, userId: string, input: { mobile?: string; profile: ScholarProfile }) {
  return saveMobile(db, userId, input.mobile ? checkMobile(input.mobile) : undefined as never, { profile: input.profile, onboarded: true });
}

export async function updateProfile(db: Db, userId: string, input: { fullName: string; mobile?: string; timeZone?: string; profile: ScholarProfile }) {
  const name = input.fullName.trim();
  if (name.length < 2) throw new AppError("name_required", "Enter your name.", 422);
  if (input.timeZone && !isTimeZone(input.timeZone)) throw new AppError("invalid_time_zone", "Choose a valid time zone.", 422);
  return saveMobile(db, userId, checkMobile(input.mobile), { fullName: name, timeZone: input.timeZone || null, profile: input.profile });
}

function isTimeZone(tz: string) {
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; }
}

export async function updateNotifPrefs(db: Db, userId: string, prefs: NotifPrefs) {
  // Account and order emails are service messages and cannot be switched off.
  const safe: NotifPrefs = { ...prefs, account: { ...prefs.account, email: true }, orders: { ...prefs.orders, email: true } };
  const marketing = safe.marketing.email || safe.marketing.whatsapp || safe.marketing.sms;
  const [row] = await db.update(t.users).set({ notifPrefs: safe, marketingOptIn: marketing }).where(eq(t.users.id, userId)).returning();
  return toUserDto(row);
}

/** Everything we hold about the user, without the password hash (FR-AUTH-10). */
export async function exportData(db: Db, userId: string) {
  const [u] = await db.select().from(t.users).where(eq(t.users.id, userId)).limit(1);
  const { passwordHash: _hash, ...account } = u;
  void _hash;
  return {
    exportedAt: new Date().toISOString(), account,
    orders: await db.select().from(t.orders).where(eq(t.orders.userId, userId)),
    enrolments: await db.select().from(t.enrolments).where(eq(t.enrolments.userId, userId)),
    progress: await db.select().from(t.lessonProgress).where(eq(t.lessonProgress.userId, userId)),
    certificates: await db.select().from(t.certificates).where(eq(t.certificates.userId, userId)),
    sessionRegistrations: await db.select().from(t.sessionRegistrations).where(eq(t.sessionRegistrations.userId, userId)),
    notifications: await db.select().from(t.notifications).where(eq(t.notifications.userId, userId)),
  };
}

/** Starts the 30-day grace period before deletion (FR-AUTH-11). */
export async function requestDeletion(db: Db, userId: string, now: Date) {
  const [row] = await db.update(t.users).set({ deletionRequestedAt: now }).where(eq(t.users.id, userId)).returning();
  await recordAudit(db, { actorId: userId, action: "account.deletion_requested", entity: `User ${row.email}`, detail: "Learner asked to delete their account" });
  return toUserDto(row);
}

export async function cancelDeletion(db: Db, userId: string) {
  const [row] = await db.update(t.users).set({ deletionRequestedAt: null }).where(eq(t.users.id, userId)).returning();
  return toUserDto(row);
}

export async function logoutEverywhere(db: Db, userId: string) {
  await destroyUserSessions(db, userId);
}

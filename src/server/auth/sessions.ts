import { and, asc, eq, ne, sql } from "drizzle-orm";

import type { Db } from "../db/client";
import { sessions, users } from "../db/schema";
import type { SessionUser } from "../api";
import { randomToken, sha256 } from "./crypto";
import { permissionsFor } from "./users";

export const SESSION_COOKIE = "sc_session";
export const IDLE_DAYS = 7; // a session ends after this long without use
export const ABSOLUTE_DAYS = 30; // and never lasts longer than this
export const MAX_SESSIONS = 3; // concurrent logins per account (BRD); the oldest is signed out
const DAY = 86400e3;
const TOUCH_AFTER_MS = 5 * 60e3;

/**
 * Starts a session. The browser gets a random token in an httpOnly cookie; the database keeps only its hash, so a
 * database leak does not hand out working sessions.
 */
export async function createSession(db: Db, userId: string, meta: { ip?: string; userAgent?: string }, now: Date) {
  const token = randomToken();
  const csrfToken = randomToken(16);
  const expiresAt = new Date(now.getTime() + IDLE_DAYS * DAY);
  await db.insert(sessions).values({ id: sha256(token), userId, csrfToken, ip: meta.ip, userAgent: meta.userAgent?.slice(0, 300), createdAt: now, lastSeenAt: now, expiresAt });
  const mine = await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, userId)).orderBy(asc(sessions.createdAt));
  for (const old of mine.slice(0, Math.max(0, mine.length - MAX_SESSIONS))) await db.delete(sessions).where(eq(sessions.id, old.id));
  await db.update(users).set({ lastLoginAt: now }).where(eq(users.id, userId));
  return { token, csrfToken, expiresAt };
}

export function cookieValue(req: Request, name = SESSION_COOKIE): string | null {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

/** Finds the logged-in user for a session token, or null if it is unknown, expired, or the account is blocked. */
export async function resolveSessionToken(db: Db, token: string, now: Date): Promise<SessionUser | null> {
  const [row] = await db.select({ s: sessions, u: users }).from(sessions).innerJoin(users, eq(users.id, sessions.userId)).where(eq(sessions.id, sha256(token))).limit(1);
  if (!row || row.s.expiresAt <= now || row.u.status !== "active") return null;
  if (now.getTime() - row.s.lastSeenAt.getTime() > TOUCH_AFTER_MS) {
    const expiresAt = new Date(Math.min(row.s.createdAt.getTime() + ABSOLUTE_DAYS * DAY, now.getTime() + IDLE_DAYS * DAY));
    if (expiresAt <= now) return null;
    await db.update(sessions).set({ lastSeenAt: now, expiresAt }).where(eq(sessions.id, row.s.id));
  }
  return { id: row.u.id, roles: row.u.roles, permissions: await permissionsFor(db, row.u.roles), sessionId: row.s.id, csrfToken: row.s.csrfToken };
}

/** The route wrapper's default: read the cookie and look the session up. */
export async function resolveSessionUser(req: Request, db: Db, now = new Date()): Promise<SessionUser | null> {
  const token = cookieValue(req);
  return token ? resolveSessionToken(db, token, now) : null;
}

export async function destroySession(db: Db, token: string) {
  await db.delete(sessions).where(eq(sessions.id, sha256(token)));
}

/** Signs the user out everywhere, or everywhere except one session (after a password change). */
export async function destroyUserSessions(db: Db, userId: string, exceptSessionId?: string) {
  await db.delete(sessions).where(exceptSessionId ? and(eq(sessions.userId, userId), ne(sessions.id, exceptSessionId)) : eq(sessions.userId, userId));
}

export async function listSessions(db: Db, userId: string) {
  return db.select({ id: sessions.id, createdAt: sessions.createdAt, lastSeenAt: sessions.lastSeenAt, userAgent: sessions.userAgent, ip: sessions.ip }).from(sessions).where(and(eq(sessions.userId, userId), sql`${sessions.expiresAt} > now()`)).orderBy(asc(sessions.createdAt));
}

/** `Set-Cookie` value. Secure outside local development; SameSite=Lax keeps it off cross-site POSTs. */
export function sessionCookie(token: string, expiresAt: Date, secure: boolean) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Expires=${expiresAt.toUTCString()}${secure ? "; Secure" : ""}`;
}
export const clearedCookie = (secure: boolean) => `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;

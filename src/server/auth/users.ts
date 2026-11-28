import { eq, inArray } from "drizzle-orm";

import type { User as ClientUser } from "~/lib/types";
import type { Db } from "../db/client";
import { rolePermissions, users } from "../db/schema";

export type UserRow = typeof users.$inferSelect;

/** The user as the browser sees them: same shape as the prototype's `User`, never the password hash. */
export function toUserDto(u: UserRow): ClientUser {
  return {
    id: u.id, email: u.email, password: "", fullName: u.fullName, mobile: u.mobile ?? undefined, avatarUrl: u.avatarUrl ?? undefined, roles: u.roles, status: u.status,
    emailVerified: u.emailVerified, onboarded: u.onboarded, policiesAccepted: u.policiesAccepted, marketingOptIn: u.marketingOptIn, createdAt: u.createdAt.toISOString(),
    lastLoginAt: u.lastLoginAt?.toISOString(), profile: (u.profile as ClientUser["profile"]) ?? undefined, notifPrefs: u.notifPrefs as ClientUser["notifPrefs"],
    timeZone: u.timeZone ?? undefined, deletionRequestedAt: u.deletionRequestedAt?.toISOString(),
  };
}

export async function permissionsFor(db: Db, roles: string[]): Promise<Set<string>> {
  if (roles.length === 0) return new Set();
  const rows = await db.select({ permission: rolePermissions.permission }).from(rolePermissions).where(inArray(rolePermissions.role, roles as never));
  return new Set(rows.map((r) => r.permission));
}

export async function findUserById(db: Db, id: string): Promise<UserRow | undefined> {
  return (await db.select().from(users).where(eq(users.id, id)).limit(1))[0];
}

/** The live permissions of these roles, for the browser's menus and buttons (the server checks every request itself). */
export async function roleTableFor(db: Db, roles: string[]): Promise<Record<string, string[]>> {
  const table: Record<string, string[]> = Object.fromEntries(roles.map((r) => [r, []]));
  if (!roles.length) return table;
  for (const r of await db.select().from(rolePermissions).where(inArray(rolePermissions.role, roles as never))) table[r.role].push(r.permission);
  return table;
}

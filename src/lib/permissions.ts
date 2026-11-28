import { ROLE_PERMISSIONS } from "~/data/roles";
import { store } from "./store";
import type { Role, User } from "./types";

export { ROLE_PERMISSIONS };

/** Every permission code the system knows, for the roles screen. */
export const ALL_PERMISSIONS = [...new Set(Object.values(ROLE_PERMISSIONS).flat())].sort();

/** Roles can be edited by a super admin (FR-ROLE-02), so the live table wins over the defaults. */
export function permissionsOf(user: User | null | undefined): Set<string> {
  const table = store.getState().rolePermissions ?? ROLE_PERMISSIONS;
  const set = new Set<string>();
  user?.roles.forEach((r) => (table[r] ?? ROLE_PERMISSIONS[r]).forEach((p) => set.add(p)));
  return set;
}

export function can(user: User | null | undefined, permission: string): boolean {
  return permissionsOf(user).has(permission);
}

export const ADMIN_ROLES: Role[] = ["content_manager", "support", "finance", "super_admin"];
export const STUDIO_ROLES: Role[] = ["instructor", "ta", "mentor", "content_manager", "super_admin"];

export function isStaff(user: User | null | undefined): boolean {
  return !!user && user.roles.some((r) => ADMIN_ROLES.includes(r));
}
export function canUseStudio(user: User | null | undefined): boolean {
  return !!user && user.roles.some((r) => STUDIO_ROLES.includes(r));
}

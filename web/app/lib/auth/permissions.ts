import type { Me } from "./me";

export function hasPermission(me: Me | null | undefined, code: string): boolean {
  return !!me && me.permissions.includes(code);
}

/** Staff can open `/admin`: any `admin.*` permission or any role other than learner (module 11). */
export function isStaff(me: Me | null | undefined): boolean {
  if (!me) return false;
  return (
    me.permissions.some((p) => p.startsWith("admin.")) ||
    me.roles.some((role) => role !== "learner")
  );
}

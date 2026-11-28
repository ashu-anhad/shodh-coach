import type { Role, User } from "./types";

// Mirrors the role table in the BRD (section 7). The real API will enforce the same codes.
export const ROLE_PERMISSIONS: Record<Role, string[]> = {
  learner: [],
  ta: ["doubt.answer", "assignment.grade"],
  mentor: ["mentoring.manage_own"],
  instructor: ["course.manage_own", "session.manage_own", "doubt.answer", "assignment.grade", "mentoring.manage_own"],
  content_manager: ["course.manage", "bundle.manage", "session.manage", "lead.view", "content.manage"],
  support: ["user.view", "order.view", "enrolment.manage", "lead.view", "support.manage"],
  finance: ["order.view", "order.manage", "coupon.manage", "report.view"],
  super_admin: [
    "course.manage", "bundle.manage", "session.manage", "lead.view", "content.manage", "user.view", "user.manage",
    "enrolment.manage", "order.view", "order.manage", "coupon.manage", "report.view", "role.manage",
    "settings.manage", "audit.view", "support.manage", "doubt.answer", "assignment.grade",
  ],
};

export function permissionsOf(user: User | null | undefined): Set<string> {
  const set = new Set<string>();
  user?.roles.forEach((r) => ROLE_PERMISSIONS[r].forEach((p) => set.add(p)));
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

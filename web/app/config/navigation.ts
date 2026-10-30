import type { Me } from "~/lib/auth/me";

/** Learner area (AppLayout). The first four also form the mobile bottom tab bar. */
export const APP_NAV = [
  { to: "/dashboard", key: "nav.dashboard", icon: "home" },
  { to: "/dashboard#my-learning", key: "nav.myLearning", icon: "book" },
  { to: "/my-roadmap", key: "nav.roadmap", icon: "map" },
  { to: "/sessions", key: "nav.sessions", icon: "video" },
  { to: "/orders", key: "nav.orders", icon: "receipt" },
  { to: "/certificates", key: "nav.certificates", icon: "award" },
  { to: "/account", key: "nav.account", icon: "user" },
] as const;

export const BOTTOM_NAV_COUNT = 4;

/** Admin nav i18n keys — literal union so the typed `t()` accepts them (all exist in admin.json). */
export type AdminNavKey =
  | "nav.dashboard"
  | "nav.users"
  | "nav.courses"
  | "nav.bundles"
  | "nav.sessions"
  | "nav.orders"
  | "nav.coupons"
  | "nav.leads"
  | "nav.testimonials"
  | "nav.stages"
  | "nav.settings"
  | "nav.auditLog"
  | "nav.accountRequests";

export interface AdminNavItem {
  to: string;
  key: AdminNavKey;
  /** Shown if the user has any of these; empty = any staff member (module 11 permission table). */
  permissions: string[];
}

export const ADMIN_NAV: AdminNavItem[] = [
  { to: "/admin", key: "nav.dashboard", permissions: [] },
  { to: "/admin/users", key: "nav.users", permissions: ["user.view"] },
  { to: "/admin/courses", key: "nav.courses", permissions: ["course.manage", "course.manage_own"] },
  { to: "/admin/bundles", key: "nav.bundles", permissions: ["bundle.manage"] },
  { to: "/admin/sessions", key: "nav.sessions", permissions: ["session.manage", "session.manage_own"] },
  { to: "/admin/orders", key: "nav.orders", permissions: ["order.view"] },
  { to: "/admin/coupons", key: "nav.coupons", permissions: ["coupon.manage"] },
  { to: "/admin/leads", key: "nav.leads", permissions: ["lead.view"] },
  { to: "/admin/testimonials", key: "nav.testimonials", permissions: ["course.manage"] },
  { to: "/admin/stages", key: "nav.stages", permissions: ["course.manage"] },
  { to: "/admin/settings", key: "nav.settings", permissions: ["settings.manage"] },
  { to: "/admin/audit-log", key: "nav.auditLog", permissions: ["audit.view"] },
  { to: "/admin/account-requests", key: "nav.accountRequests", permissions: ["user.manage"] },
];

/** Admin nav filtered to what this user may open. The server still enforces each permission. */
export function adminNavFor(me: Me): AdminNavItem[] {
  return ADMIN_NAV.filter(
    (item) => item.permissions.length === 0 || item.permissions.some((p) => me.permissions.includes(p)),
  );
}

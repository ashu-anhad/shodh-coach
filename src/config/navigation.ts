import type { IconName } from "~/components/layout/Icon";

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  /** Shown if the user has any of these permissions; empty or missing = everyone who can see the area. */
  permissions?: string[];
  /** Also appears in the mobile bottom tab bar. */
  bottom?: boolean;
}

export const APP_NAV: NavItem[] = [
  { href: "/dashboard", label: "My Learning", icon: "home", bottom: true },
  { href: "/my-roadmap", label: "My roadmap", icon: "map", bottom: true },
  { href: "/sessions", label: "Live sessions", icon: "video", bottom: true },
  { href: "/doubts", label: "Doubts", icon: "chat", bottom: true },
  { href: "/mentoring", label: "Mentoring", icon: "users" },
  { href: "/membership", label: "Membership", icon: "star" },
  { href: "/orders", label: "Orders", icon: "receipt" },
  { href: "/certificates", label: "Certificates", icon: "award" },
  { href: "/resources", label: "Resources", icon: "file" },
  { href: "/tickets", label: "Support", icon: "ticket" },
  { href: "/account", label: "Account", icon: "user", bottom: true },
];

export const STUDIO_NAV: NavItem[] = [
  { href: "/studio", label: "Overview", icon: "chart" },
  { href: "/studio/courses", label: "Courses", icon: "book", permissions: ["course.manage_own", "course.manage"] },
  { href: "/studio/sessions", label: "Live sessions", icon: "video", permissions: ["session.manage_own", "session.manage"] },
  { href: "/studio/doubts", label: "Doubt inbox", icon: "chat", permissions: ["doubt.answer"] },
  { href: "/studio/grading", label: "Grading", icon: "edit", permissions: ["assignment.grade"] },
  { href: "/studio/announcements", label: "Announcements", icon: "bell", permissions: ["course.manage_own", "course.manage"] },
  { href: "/studio/mentoring", label: "Mentoring", icon: "users", permissions: ["mentoring.manage_own"] },
];

export const ADMIN_NAV: NavItem[] = [
  { href: "/admin", label: "Dashboard", icon: "chart" },
  { href: "/admin/users", label: "Users", icon: "users", permissions: ["user.view"] },
  { href: "/admin/courses", label: "Courses", icon: "book", permissions: ["course.manage"] },
  { href: "/admin/bundles", label: "Bundles", icon: "tag", permissions: ["bundle.manage"] },
  { href: "/admin/sessions", label: "Sessions and mentors", icon: "video", permissions: ["session.manage"] },
  { href: "/admin/content", label: "Site content", icon: "file", permissions: ["content.manage"] },
  { href: "/admin/resources", label: "Resource library", icon: "download", permissions: ["content.manage"] },
  { href: "/admin/certificates", label: "Certificates", icon: "award", permissions: ["course.manage"] },
  { href: "/admin/orders", label: "Orders", icon: "receipt", permissions: ["order.view"] },
  { href: "/admin/refunds", label: "Refunds", icon: "logout", permissions: ["order.manage"] },
  { href: "/admin/coupons", label: "Coupons", icon: "tag", permissions: ["coupon.manage"] },
  { href: "/admin/memberships", label: "Memberships", icon: "star", permissions: ["order.manage"] },
  { href: "/admin/support", label: "Support tickets", icon: "ticket", permissions: ["support.manage"] },
  { href: "/admin/doubts", label: "Doubt monitor", icon: "chat", permissions: ["support.manage"] },
  { href: "/admin/notifications", label: "Notifications", icon: "bell", permissions: ["content.manage"] },
  { href: "/admin/reports", label: "Reports", icon: "chart", permissions: ["report.view"] },
  { href: "/admin/leads", label: "Leads", icon: "mail", permissions: ["lead.view"] },
  { href: "/admin/roles", label: "Roles", icon: "shield", permissions: ["role.manage"] },
  { href: "/admin/settings", label: "Settings", icon: "settings", permissions: ["settings.manage"] },
  { href: "/admin/audit-log", label: "Audit log", icon: "lock", permissions: ["audit.view"] },
];

/** Where each kind of user lands after login. */
export function homeFor(user: { roles: string[]; onboarded: boolean }): string {
  if (user.roles.some((r) => ["content_manager", "support", "finance", "super_admin"].includes(r))) return "/admin";
  if (user.roles.includes("instructor")) return "/studio";
  return user.onboarded ? "/dashboard" : "/onboarding";
}

/** Only allow relative, same-origin paths as `next` (prevents open redirects). */
export function safeNext(next: string | null | undefined, fallback = "/dashboard"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return fallback;
  // URL parsers drop tabs and newlines and read "\" as "/", so "/\t/evil.test" would become "//evil.test".
  if (/[\u0000-\u001f\u007f\\]/.test(next)) return fallback;
  const base = "https://same.invalid";
  try {
    const url = new URL(next, base);
    return url.origin === base ? `${url.pathname}${url.search}${url.hash}` : fallback;
  } catch {
    return fallback;
  }
}

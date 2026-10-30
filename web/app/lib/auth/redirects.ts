/** Paths that need a logged-in user (AppLayout and AdminLayout routes). */
const PROTECTED_PREFIXES = [
  "/onboarding",
  "/dashboard",
  "/learn",
  "/my-roadmap",
  "/sessions",
  "/orders",
  "/certificates",
  "/account",
  "/checkout",
  "/admin",
];

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** `/login?next=/dashboard`: keeps slashes readable, escapes everything else. */
export function loginUrl(next: string): string {
  return `/login?next=${encodeURIComponent(next).replace(/%2F/gi, "/")}`;
}

/** Only allow relative, same-origin paths as `next` (prevents open redirects). */
export function safeNext(next: string | null | undefined, fallback = "/dashboard"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return fallback;
  }
  return next;
}

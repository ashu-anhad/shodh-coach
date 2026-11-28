"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

import { useCurrentUser } from "~/lib/hooks";
import type { User } from "~/lib/types";
import { ForbiddenPage } from "./ErrorPages";
import { FullPageSpinner } from "./FullPageSpinner";

const ONBOARDING_EXEMPT = ["/onboarding", "/account"];

/**
 * Route guard for pages behind login. Not logged in: go to /login?next=... . A learner who hasn't
 * finished onboarding (or accepted the policies) is sent there first. `allow` restricts by role.
 */
export function RequireAuth({
  children,
  allow,
  requireOnboarded = false,
}: {
  children: React.ReactNode;
  allow?: (user: User) => boolean;
  requireOnboarded?: boolean;
}) {
  const { user, ready } = useCurrentUser();
  const router = useRouter();
  const pathname = usePathname();

  const exempt = ONBOARDING_EXEMPT.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const needsConsent = !!user && !user.policiesAccepted && pathname !== "/onboarding/consent";
  const needsOnboarding = requireOnboarded && !!user && user.policiesAccepted && !user.onboarded && !exempt;

  useEffect(() => {
    if (!ready) return;
    if (!user) {
      const next = pathname + window.location.search;
      router.replace(`/login?next=${encodeURIComponent(next).replace(/%2F/gi, "/")}`);
    } else if (needsConsent) router.replace("/onboarding/consent");
    else if (needsOnboarding) router.replace("/onboarding");
  }, [ready, user, needsConsent, needsOnboarding, pathname, router]);

  if (!ready || !user || needsConsent || needsOnboarding) return <FullPageSpinner />;
  if (allow && !allow(user)) return <ForbiddenPage />;
  return <>{children}</>;
}

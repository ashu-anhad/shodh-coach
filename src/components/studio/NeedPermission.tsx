"use client";

import { ForbiddenPage } from "~/components/layout/ErrorPages";
import { useCurrentUser } from "~/lib/hooks";
import { can } from "~/lib/permissions";

/** Renders the page only for users with one of the permissions; others see the 403 page. */
export function NeedPermission({ any, children }: { any: string[]; children: React.ReactNode }) {
  const { user } = useCurrentUser();
  if (!user) return null;
  return any.some((p) => can(user, p)) ? <>{children}</> : <ForbiddenPage />;
}

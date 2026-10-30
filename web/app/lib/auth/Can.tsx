import type { ReactNode } from "react";

import { useMe } from "./me";
import { hasPermission } from "./permissions";

/**
 * Show children only if the user has `permission`. This only hides UI: the server enforces every
 * permission itself (SEC-03).
 */
export function Can({
  permission,
  children,
  fallback = null,
}: {
  permission: string;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { data: me } = useMe();
  return <>{hasPermission(me, permission) ? children : fallback}</>;
}

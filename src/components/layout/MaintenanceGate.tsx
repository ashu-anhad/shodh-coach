"use client";

import { usePathname } from "next/navigation";

import { useAppState, useCurrentUser } from "~/lib/hooks";
import { isStaff } from "~/lib/permissions";
import { Logo } from "./Logo";

const OPEN = ["/login", "/admin", "/dev"];

/** While maintenance mode is on, everyone except staff sees a holding page (FR-ADM maintenance). */
export function MaintenanceGate({ children }: { children: React.ReactNode }) {
  const m = useAppState((s) => s.settings.maintenance);
  const { user, ready } = useCurrentUser();
  const path = usePathname();
  if (!m.on || !ready || isStaff(user) || OPEN.some((p) => path === p || path.startsWith(`${p}/`))) return <>{children}</>;
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
      <Logo size="lg" />
      <h1 className="text-3xl font-semibold">We will be right back</h1>
      <p className="max-w-md text-muted">{m.message}</p>
    </div>
  );
}

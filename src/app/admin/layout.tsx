"use client";

import { ConsoleShell } from "~/components/layout/ConsoleShell";
import { RequireAuth } from "~/components/layout/RequireAuth";
import { ADMIN_NAV } from "~/config/navigation";
import { isStaff } from "~/lib/permissions";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth allow={isStaff}>
      <ConsoleShell area="Admin" home="/admin" items={ADMIN_NAV}>{children}</ConsoleShell>
    </RequireAuth>
  );
}

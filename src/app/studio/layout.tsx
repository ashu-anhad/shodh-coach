"use client";

import { ConsoleShell } from "~/components/layout/ConsoleShell";
import { RequireAuth } from "~/components/layout/RequireAuth";
import { StudioData } from "~/components/layout/StudioData";
import { STUDIO_NAV } from "~/config/navigation";
import { canUseStudio } from "~/lib/permissions";

export default function StudioLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth allow={canUseStudio}>
      <StudioData />
      <ConsoleShell area="Instructor studio" home="/studio" items={STUDIO_NAV}>{children}</ConsoleShell>
    </RequireAuth>
  );
}

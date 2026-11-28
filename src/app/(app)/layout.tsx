import { AppShell } from "~/components/layout/AppShell";
import { RequireAuth } from "~/components/layout/RequireAuth";

/** Learner area: requires a logged-in user who has finished onboarding. */
export default function LearnerLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth requireOnboarded>
      <AppShell>{children}</AppShell>
    </RequireAuth>
  );
}

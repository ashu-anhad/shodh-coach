"use client";

import { Logo } from "~/components/layout/Logo";
import { RequireAuth } from "~/components/layout/RequireAuth";
import { MAIN_ID } from "~/components/layout/SkipLink";

/** Onboarding needs a login but, unlike the learner area, not a finished questionnaire. */
export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth>
      <div className="flex min-h-dvh flex-col bg-neutral-50">
        <header className="mx-auto w-full max-w-2xl px-4 py-6"><Logo /></header>
        <main id={MAIN_ID} className="flex flex-1 items-start justify-center px-4 pb-12">
          <div className="w-full max-w-2xl rounded-xl border border-neutral-200 bg-white p-6 shadow-sm sm:p-8">{children}</div>
        </main>
      </div>
    </RequireAuth>
  );
}

import { useTranslation } from "react-i18next";
import { Outlet } from "react-router";

import { Logo } from "~/components/layout/Logo";
import { MAIN_ID } from "~/components/layout/SkipLink";

/** Centred-card shell for login, signup and password flows. */
export default function AuthLayout() {
  const { t } = useTranslation("auth");
  return (
    <div className="flex min-h-dvh flex-col bg-neutral-50">
      <header className="mx-auto w-full max-w-md px-4 py-6">
        <Logo />
      </header>
      <main id={MAIN_ID} className="flex flex-1 items-start justify-center px-4 pb-12">
        <div className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-6 shadow-sm sm:p-8">
          <Outlet />
        </div>
      </main>
      <p className="pb-8 text-center text-sm text-muted">{t("backHome")}</p>
    </div>
  );
}

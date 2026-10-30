import { useTranslation } from "react-i18next";
import { NavLink, Outlet } from "react-router";

import { FullPageSpinner } from "~/components/layout/FullPageSpinner";
import { Logo } from "~/components/layout/Logo";
import { NavIcon } from "~/components/layout/NavIcon";
import { MAIN_ID } from "~/components/layout/SkipLink";
import { UserMenu } from "~/components/layout/UserMenu";
import { TimeZoneContext } from "~/components/ui";
import { requireUser } from "~/lib/auth";
import { cn } from "~/lib/cn";
import { DEFAULT_TIME_ZONE } from "~/lib/format";
import { APP_NAV, BOTTOM_NAV_COUNT } from "~/config/navigation";
import type { Route } from "./+types/app";

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  const me = await requireUser(request);
  return { me };
}

export function HydrateFallback() {
  return <FullPageSpinner />;
}

export default function AppLayout({ loaderData }: Route.ComponentProps) {
  const { me } = loaderData;
  const { t } = useTranslation("app");
  const bottom = APP_NAV.slice(0, BOTTOM_NAV_COUNT);

  const sideLink = ({ isActive }: { isActive: boolean }) =>
    cn(
      "flex min-h-tap items-center gap-3 rounded-md px-3 text-sm font-medium",
      isActive ? "bg-accent-100 text-accent-800" : "text-text hover:bg-neutral-100",
    );
  const tabLink = ({ isActive }: { isActive: boolean }) =>
    cn(
      "flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-xs",
      isActive ? "text-accent-800" : "text-muted",
    );

  return (
    <TimeZoneContext.Provider value={me.timezone ?? DEFAULT_TIME_ZONE}>
      <div className="flex min-h-dvh flex-col">
        <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white">
          <div className="flex h-16 items-center gap-2 px-4">
            <Logo to="/dashboard" />
            <div className="ml-auto">
              <UserMenu me={me} />
            </div>
          </div>
        </header>

        <div className="mx-auto flex w-full max-w-6xl flex-1">
          <nav aria-label={t("nav.label")} className="hidden w-56 shrink-0 p-4 md:block">
            <ul className="flex flex-col gap-1">
              {APP_NAV.map((item) => (
                <li key={item.to}>
                  <NavLink to={item.to} end className={sideLink}>
                    <NavIcon name={item.icon} />
                    {t(item.key)}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>

          <main id={MAIN_ID} className="min-w-0 flex-1 pb-24 md:pb-10">
            <Outlet />
          </main>
        </div>

        <nav
          aria-label={t("nav.label")}
          className="fixed inset-x-0 bottom-0 z-30 flex border-t border-neutral-200 bg-white md:hidden"
        >
          {bottom.map((item) => (
            <NavLink key={item.to} to={item.to} end className={tabLink}>
              <NavIcon name={item.icon} />
              {t(item.key)}
            </NavLink>
          ))}
        </nav>
      </div>
    </TimeZoneContext.Provider>
  );
}

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Outlet } from "react-router";

import { FullPageSpinner } from "~/components/layout/FullPageSpinner";
import { Logo } from "~/components/layout/Logo";
import { MAIN_ID } from "~/components/layout/SkipLink";
import { UserMenu } from "~/components/layout/UserMenu";
import { Drawer } from "~/components/ui";
import { adminNavFor } from "~/config/navigation";
import { requireStaff } from "~/lib/auth";
import { cn } from "~/lib/cn";
import type { Route } from "./+types/admin";

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  const me = await requireStaff(request);
  return { me };
}

export function HydrateFallback() {
  return <FullPageSpinner />;
}

export default function AdminLayout({ loaderData }: Route.ComponentProps) {
  const { me } = loaderData;
  const { t } = useTranslation("admin");
  const [navOpen, setNavOpen] = useState(false);
  const items = adminNavFor(me);

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "flex min-h-tap w-full items-center rounded-md px-3 text-sm font-medium",
      isActive ? "bg-accent-100 text-accent-800" : "text-text hover:bg-neutral-100",
    );

  const navList = (
    <ul className="flex flex-col gap-1" onClick={() => setNavOpen(false)}>
      {items.map((item) => (
        <li key={item.to}>
          <NavLink to={item.to} end={item.to === "/admin"} className={linkClass}>
            {t(item.key)}
          </NavLink>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white">
        <div className="flex h-16 items-center gap-2 px-4">
          <button
            type="button"
            className="-ml-2 inline-flex min-h-tap min-w-tap items-center justify-center rounded-md hover:bg-neutral-100 lg:hidden"
            aria-expanded={navOpen}
            onClick={() => setNavOpen(true)}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 6h16M4 12h16M4 18h16" strokeLinecap="round" />
            </svg>
            <span className="sr-only">{t("openNav")}</span>
          </button>
          <Logo to="/admin" />
          <span className="rounded bg-neutral-100 px-2 py-0.5 text-xs font-semibold text-muted">{t("title")}</span>
          <div className="ml-auto flex items-center gap-3">
            <Link to="/" className="hidden text-sm text-accent-800 hover:underline sm:inline">
              {t("backToSite")}
            </Link>
            <UserMenu me={me} />
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-7xl flex-1">
        <nav aria-label={t("nav.label")} className="hidden w-60 shrink-0 p-4 lg:block">
          {navList}
        </nav>
        <main id={MAIN_ID} className="min-w-0 flex-1 p-4">
          <Outlet />
        </main>
      </div>

      <Drawer open={navOpen} onClose={() => setNavOpen(false)} title={t("nav.label")} side="left" closeLabel={t("close", { ns: "common" })}>
        <nav aria-label={t("nav.label")}>{navList}</nav>
      </Drawer>
    </div>
  );
}

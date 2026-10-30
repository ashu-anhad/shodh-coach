import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink } from "react-router";

import { Button } from "~/components/ui/Button";
import { Drawer } from "~/components/ui/Modal";
import { useMe } from "~/lib/auth";
import { useCart } from "~/lib/cart";
import { cn } from "~/lib/cn";
import { Logo } from "./Logo";
import { UserMenu } from "./UserMenu";

const NAV = [
  { to: "/roadmap", key: "nav.roadmap" },
  { to: "/courses", key: "nav.courses" },
  { to: "/live", key: "nav.live" },
  { to: "/pricing", key: "nav.pricing" },
] as const;

function CartLink() {
  const { t } = useTranslation();
  const { count } = useCart();
  return (
    <Link
      to="/cart"
      className="relative inline-flex min-h-tap min-w-tap items-center justify-center rounded-md text-text hover:bg-neutral-100"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M3 3h2l2.4 12.2a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 2-1.6L22 7H6" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="10" cy="20.5" r="1.5" />
        <circle cx="18" cy="20.5" r="1.5" />
      </svg>
      {count > 0 && (
        <span aria-hidden="true" className="absolute top-1 right-0 min-w-5 rounded-full bg-accent px-1 text-center text-xs font-semibold text-accent-fg">
          {count}
        </span>
      )}
      <span className="sr-only">{count > 0 ? t("cart.labelWithCount", { count }) : t("cart.label")}</span>
    </Link>
  );
}

function AuthArea() {
  const { t } = useTranslation();
  const { data: me, isPending } = useMe();
  // Reserve the space while `me` loads (and in pre-rendered HTML) to avoid layout shift.
  if (isPending) return <span className="inline-block h-11 w-11 sm:w-40" aria-hidden="true" />;
  if (me) return <UserMenu me={me} />;
  return (
    <div className="flex items-center gap-2">
      <Button to="/login" variant="ghost" size="sm" className="hidden sm:inline-flex">
        {t("auth.login")}
      </Button>
      <Button to="/signup" size="sm">
        {t("auth.signup")}
      </Button>
    </div>
  );
}

export function PublicHeader() {
  const { t } = useTranslation();
  const [menuOpen, setMenuOpen] = useState(false);
  const { data: me } = useMe();
  const linkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "inline-flex min-h-tap items-center rounded-md px-3 text-base font-medium hover:bg-neutral-100",
      isActive ? "text-accent-800" : "text-text",
    );

  return (
    <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-4">
        <button
          type="button"
          className="-ml-2 inline-flex min-h-tap min-w-tap items-center justify-center rounded-md hover:bg-neutral-100 md:hidden"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M4 6h16M4 12h16M4 18h16" strokeLinecap="round" />
          </svg>
          <span className="sr-only">{t("openMenu")}</span>
        </button>
        <Logo />
        <nav aria-label={t("nav.main")} className="ml-6 hidden md:block">
          <ul className="flex gap-1">
            {NAV.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} className={linkClass}>
                  {t(item.key)}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <CartLink />
          <AuthArea />
        </div>
      </div>

      <Drawer open={menuOpen} onClose={() => setMenuOpen(false)} title={t("menu")} side="left" closeLabel={t("close")}>
        <nav aria-label={t("nav.main")}>
          <ul className="flex flex-col gap-1" onClick={() => setMenuOpen(false)}>
            {NAV.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} className={(state) => cn(linkClass(state), "w-full")}>
                  {t(item.key)}
                </NavLink>
              </li>
            ))}
            {!me && (
              <li>
                <NavLink to="/login" className={(state) => cn(linkClass(state), "w-full")}>
                  {t("auth.login")}
                </NavLink>
              </li>
            )}
          </ul>
        </nav>
      </Drawer>
    </header>
  );
}

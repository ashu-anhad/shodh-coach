import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { isStaff, type Me, useLogout } from "~/lib/auth";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

/** Avatar button with a disclosure menu: dashboard, account, admin (staff), log out. */
export function UserMenu({ me }: { me: Me }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const logout = useLogout();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const itemClass = "flex min-h-tap w-full items-center px-4 text-left text-sm text-text hover:bg-neutral-100";

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex min-h-tap min-w-tap items-center justify-center rounded-full"
      >
        {me.avatar_url ? (
          <img src={me.avatar_url} alt="" className="size-9 rounded-full object-cover" />
        ) : (
          <span aria-hidden="true" className="inline-flex size-9 items-center justify-center rounded-full bg-accent-100 text-sm font-semibold text-accent-800">
            {initials(me.full_name)}
          </span>
        )}
        <span className="sr-only">
          {t("auth.accountMenu")}: {me.full_name}
        </span>
      </button>
      {open && (
        <div id={menuId} className="absolute right-0 z-40 mt-2 w-56 rounded-lg border border-neutral-200 bg-white py-1 shadow-lg">
          <p className="truncate border-b border-neutral-200 px-4 py-2 text-sm text-muted">{me.email}</p>
          <ul onClick={() => setOpen(false)}>
            <li>
              <Link to="/dashboard" className={itemClass}>
                {t("auth.dashboard")}
              </Link>
            </li>
            <li>
              <Link to="/account" className={itemClass}>
                {t("auth.account")}
              </Link>
            </li>
            {isStaff(me) && (
              <li>
                <Link to="/admin" className={itemClass}>
                  {t("auth.admin")}
                </Link>
              </li>
            )}
            <li>
              <button type="button" className={itemClass} onClick={() => logout.mutate()} disabled={logout.isPending}>
                {t("auth.logout")}
              </button>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}

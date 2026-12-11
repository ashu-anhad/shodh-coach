"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { Drawer } from "~/components/ui/Modal";
import type { NavItem } from "~/config/navigation";
import { cn } from "~/lib/cn";
import { useCurrentUser } from "~/lib/hooks";
import { useAppState } from "~/lib/hooks";
import { permissionsOf } from "~/lib/permissions";
import { Icon } from "./Icon";
import { Logo } from "./Logo";
import { MAIN_ID } from "./SkipLink";
import { UserMenu } from "./UserMenu";

/** Shell shared by the instructor studio and the admin back office: sidebar filtered by permission. */
export function ConsoleShell({
  area,
  home,
  items,
  children,
}: {
  area: string;
  home: string;
  items: NavItem[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { user } = useCurrentUser();
  const [open, setOpen] = useState(false);
  useAppState((s) => s.rolePermissions); // re-render when a super admin edits roles
  const perms = permissionsOf(user);
  const visible = items.filter((i) => !i.permissions?.length || i.permissions.some((p) => perms.has(p)));
  const active = (href: string) => pathname === href || (href !== home && pathname.startsWith(`${href}/`));

  const list = (
    <ul className="flex flex-col gap-0.5" onClick={() => setOpen(false)}>
      {visible.map((item) => (
        <li key={item.href}>
          <Link
            href={item.href}
            aria-current={active(item.href) ? "page" : undefined}
            className={cn(
              "flex min-h-tap items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors",
              active(item.href) ? "bg-accent text-accent-fg shadow-sm" : "text-text hover:bg-accent-50 hover:text-accent-800",
            )}
          >
            <Icon name={item.icon} />
            {item.label}
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white">
        <div className="flex h-16 items-center gap-2 px-4">
          <button
            type="button"
            className="-ml-2 inline-flex min-h-tap min-w-tap items-center justify-center rounded-md hover:bg-neutral-100 lg:hidden"
            aria-expanded={open}
            onClick={() => setOpen(true)}
          >
            <Icon name="menu" className="size-6" />
            <span className="sr-only">Open {area} menu</span>
          </button>
          <Logo href={home} />
          <span className="rounded-full bg-highlight px-2.5 py-0.5 text-xs font-bold text-highlight-fg">{area}</span>
          <div className="ml-auto flex items-center gap-3">
            <Link href="/" className="hidden text-sm text-accent-800 hover:underline sm:inline">Back to site</Link>
            {user && <UserMenu user={user} />}
          </div>
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-7xl flex-1">
        <nav aria-label={area} className="hidden w-60 shrink-0 p-4 lg:block">{list}</nav>
        <main id={MAIN_ID} className="min-w-0 flex-1 p-4 sm:p-6">{children}</main>
      </div>
      <Drawer open={open} onClose={() => setOpen(false)} title={area} side="left" closeLabel="Close">
        <nav aria-label={area}>{list}</nav>
      </Drawer>
    </div>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { TimeZoneContext } from "~/components/ui/DateTime";
import { DEFAULT_TIME_ZONE } from "~/lib/format";
import { APP_NAV } from "~/config/navigation";
import { cn } from "~/lib/cn";
import { useCurrentUser } from "~/lib/hooks";
import { useAppState } from "~/lib/hooks";
import { resendVerification } from "~/lib/services/auth";
import { toast } from "~/lib/toast";
import { Icon } from "./Icon";
import { Logo } from "./Logo";
import { MAIN_ID } from "./SkipLink";
import { UserMenu } from "./UserMenu";

function isActive(pathname: string, href: string) {
  return pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));
}

function Bell() {
  const { user } = useCurrentUser();
  const notifications = useAppState((s) => s.notifications);
  const unread = user ? notifications.filter((n) => n.userId === user.id && !n.read).length : 0;
  return (
    <Link href="/notifications" className="relative inline-flex min-h-tap min-w-tap items-center justify-center rounded-md hover:bg-neutral-100">
      <Icon name="bell" className="size-6" />
      {unread > 0 && <span aria-hidden="true" className="absolute top-1.5 right-1.5 size-2.5 rounded-full bg-danger" />}
      <span className="sr-only">Notifications{unread ? `, ${unread} unread` : ""}</span>
    </Link>
  );
}

/** Learner area: top bar, side navigation on desktop, bottom tab bar on phones. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user } = useCurrentUser();
  const bottom = APP_NAV.filter((i) => i.bottom);

  return (
    <TimeZoneContext.Provider value={user?.timeZone ?? DEFAULT_TIME_ZONE}>
    <div className="flex min-h-dvh flex-col bg-surface">
      <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white">
        <div className="flex h-16 items-center gap-2 px-4">
          <Logo href="/dashboard" />
          <div className="ml-auto flex items-center gap-1">
            <Link href="/courses" className="hidden min-h-tap items-center rounded-md px-3 text-sm font-medium hover:bg-neutral-100 sm:inline-flex">Browse courses</Link>
            <Bell />
            {user && <UserMenu user={user} />}
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-7xl flex-1">
        <nav aria-label="Learner" className="hidden w-60 shrink-0 p-4 md:block">
          <ul className="flex flex-col gap-1">
            {APP_NAV.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={isActive(pathname, item.href) ? "page" : undefined}
                  className={cn(
                    "flex min-h-tap items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors",
                    isActive(pathname, item.href) ? "bg-accent text-accent-fg shadow-sm" : "text-text hover:bg-accent-50 hover:text-accent-800",
                  )}
                >
                  <Icon name={item.icon} />
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <main id={MAIN_ID} className="min-w-0 flex-1 p-4 pb-24 sm:p-6 md:pb-10">
          {user && !user.emailVerified && (
            <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-md border border-warning-200 bg-warning-50 p-3 text-sm">
              <span>Please verify your email ({user.email}) to buy courses.</span>
              <button type="button" className="min-h-tap font-medium underline" onClick={async () => { await resendVerification(user.email); toast.success("Verification email sent. See the mock mailbox."); }}>Resend email</button>
            </div>
          )}
          {children}
        </main>
      </div>

      <nav aria-label="Learner" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-neutral-200 bg-white md:hidden">
        {bottom.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive(pathname, item.href) ? "page" : undefined}
            className={cn(
              "flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-xs",
              isActive(pathname, item.href) ? "font-semibold text-accent-800 [&>svg]:rounded-full [&>svg]:bg-accent-100 [&>svg]:p-0.5" : "text-muted",
            )}
          >
            <Icon name={item.icon} />
            {item.label.replace("My ", "")}
          </Link>
        ))}
      </nav>
    </div>
    </TimeZoneContext.Provider>
  );
}

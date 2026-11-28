"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "~/components/ui/Button";
import { Drawer } from "~/components/ui/Modal";
import { cn } from "~/lib/cn";
import { useCart } from "~/lib/cart";
import { useCurrentUser } from "~/lib/hooks";
import { Icon } from "./Icon";
import { Logo } from "./Logo";
import { UserMenu } from "./UserMenu";

const NAV = [
  { href: "/roadmap", label: "Roadmap" },
  { href: "/courses", label: "Courses" },
  { href: "/live", label: "Live" },
  { href: "/mentors", label: "Mentors" },
  { href: "/pricing", label: "Pricing" },
] as const;

function HeaderSearch({ onDone }: { onDone?: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  return (
    <form
      role="search"
      className="relative w-full"
      onSubmit={(e) => {
        e.preventDefault();
        router.push(q.trim() ? `/courses?q=${encodeURIComponent(q.trim())}` : "/courses");
        onDone?.();
      }}
    >
      <label htmlFor="site-search" className="sr-only">Search courses, bundles and sessions</label>
      <input
        id="site-search"
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search courses, tools, topics"
        className="w-full rounded-full border border-border bg-surface py-2 pr-10 pl-4 text-sm"
      />
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-muted"><Icon name="search" className="size-4" /></span>
    </form>
  );
}

function CartLink() {
  const { count } = useCart();
  return (
    <Link href="/cart" className="relative inline-flex min-h-tap min-w-tap items-center justify-center rounded-md text-text hover:bg-neutral-100">
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M3 3h2l2.4 12.2a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 2-1.6L22 7H6" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="10" cy="20.5" r="1.5" />
        <circle cx="18" cy="20.5" r="1.5" />
      </svg>
      {count > 0 && (
        <span aria-hidden="true" className="absolute top-1 right-0 min-w-5 rounded-full bg-accent px-1 text-center text-xs font-semibold text-accent-fg">{count}</span>
      )}
      <span className="sr-only">{count > 0 ? `Cart, ${count} item${count === 1 ? "" : "s"}` : "Cart"}</span>
    </Link>
  );
}

function AuthArea() {
  const { user, ready } = useCurrentUser();
  // Reserve the space while saved data loads, to avoid layout shift.
  if (!ready) return <span className="inline-block h-11 w-11 sm:w-40" aria-hidden="true" />;
  if (user) return <UserMenu user={user} />;
  return (
    <div className="flex items-center gap-2">
      <Button href="/login" variant="ghost" size="sm" className="hidden sm:inline-flex">Log in</Button>
      <Button href="/signup" size="sm">Sign up</Button>
    </div>
  );
}

export function PublicHeader() {
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = usePathname();
  const { user } = useCurrentUser();
  const linkClass = (href: string) =>
    cn(
      "inline-flex min-h-tap items-center rounded-md px-3 text-base font-medium hover:bg-neutral-100",
      pathname === href || pathname.startsWith(`${href}/`) ? "text-accent-800" : "text-text",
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
          <Icon name="menu" className="size-6" />
          <span className="sr-only">Open menu</span>
        </button>
        <Logo />
        <nav aria-label="Main" className="ml-4 hidden md:block">
          <ul className="flex gap-0.5">
            {NAV.map((item) => (
              <li key={item.href}><Link href={item.href} className={linkClass(item.href)}>{item.label}</Link></li>
            ))}
          </ul>
        </nav>
        <div className="mx-2 hidden max-w-xs flex-1 lg:block"><HeaderSearch /></div>
        <div className="ml-auto flex items-center gap-1">
          <CartLink />
          <AuthArea />
        </div>
      </div>

      <Drawer open={menuOpen} onClose={() => setMenuOpen(false)} title="Menu" side="left" closeLabel="Close">
        <div className="mb-4"><HeaderSearch onDone={() => setMenuOpen(false)} /></div>
        <nav aria-label="Main">
          <ul className="flex flex-col gap-1" onClick={() => setMenuOpen(false)}>
            {NAV.map((item) => (
              <li key={item.href}><Link href={item.href} className={cn(linkClass(item.href), "w-full")}>{item.label}</Link></li>
            ))}
            <li><Link href="/resources" className={cn(linkClass("/resources"), "w-full")}>Resources</Link></li>
            <li><Link href="/help" className={cn(linkClass("/help"), "w-full")}>Help</Link></li>
            {!user && <li><Link href="/login" className={cn(linkClass("/login"), "w-full")}>Log in</Link></li>}
          </ul>
        </nav>
      </Drawer>
    </header>
  );
}

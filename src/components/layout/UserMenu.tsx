"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { canUseStudio, isStaff } from "~/lib/permissions";
import { logout } from "~/lib/services/auth";
import type { User } from "~/lib/types";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

/** Avatar button with a disclosure menu. Links shown depend on the user's roles. */
export function UserMenu({ user }: { user: User }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const router = useRouter();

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
        <span aria-hidden="true" className="inline-flex size-9 items-center justify-center rounded-full bg-accent-100 text-sm font-semibold text-accent-800">
          {initials(user.fullName)}
        </span>
        <span className="sr-only">Account menu: {user.fullName}</span>
      </button>
      {open && (
        <div id={menuId} className="absolute right-0 z-40 mt-2 w-60 rounded-lg border border-neutral-200 bg-white py-1 shadow-lg">
          <div className="border-b border-neutral-200 px-4 py-2">
            <p className="truncate text-sm font-medium">{user.fullName}</p>
            <p className="truncate text-xs text-muted">{user.email}</p>
          </div>
          <ul onClick={() => setOpen(false)}>
            <li><Link href="/dashboard" className={itemClass}>My Learning</Link></li>
            <li><Link href="/account" className={itemClass}>Account</Link></li>
            {canUseStudio(user) && <li><Link href="/studio" className={itemClass}>Instructor studio</Link></li>}
            {isStaff(user) && <li><Link href="/admin" className={itemClass}>Admin</Link></li>}
            <li>
              <button
                type="button"
                className={itemClass}
                onClick={async () => {
                  await logout();
                  router.push("/");
                }}
              >
                Log out
              </button>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}

"use client";

import Link from "next/link";

import { useAppState } from "~/lib/hooks";

/** The announcement strip an admin can switch on in Site content. */
export function SiteBanner() {
  const b = useAppState((s) => s.siteContent.banner);
  if (!b.enabled) return null;
  return (
    <div role="region" aria-label="Announcement" className="bg-highlight px-4 py-2 text-center text-sm font-medium text-highlight-fg">
      {b.href ? <Link href={b.href} className="underline">{b.text}</Link> : b.text}
    </div>
  );
}

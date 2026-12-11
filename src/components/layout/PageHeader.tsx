"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { ADMIN_NAV, APP_NAV, STUDIO_NAV } from "~/config/navigation";

import { IconTile, type SectionTone } from "~/components/ui/Section";
import type { IconName } from "~/components/layout/Icon";
import { cn } from "~/lib/cn";

/** Public pages that have no menu entry with an icon. */
const PUBLIC_ICONS: Record<string, IconName> = {
  "/courses": "book", "/live": "video", "/mentors": "users", "/instructors": "user", "/roadmap": "map", "/resources": "download",
  "/faq": "help", "/help": "help", "/about": "info", "/contact": "mail", "/verify": "award", "/bundles": "tag", "/pricing": "star", "/cart": "receipt",
};
const MENU = [...APP_NAV, ...STUDIO_NAV, ...ADMIN_NAV, ...Object.entries(PUBLIC_ICONS).map(([href, icon]) => ({ href, icon }))];

/** The icon of the menu entry this page belongs to (the longest matching link). */
function useMenuIcon(): IconName | undefined {
  const path = usePathname() ?? "";
  return MENU.filter((m) => path === m.href || path.startsWith(`${m.href}/`)).sort((a, b) => b.href.length - a.href.length)[0]?.icon;
}

/** The top of a page: an optional icon tile and short label, a bold title, a one-line description and actions on the right. */
export function PageHeader({
  title,
  description,
  actions,
  icon,
  tone = "teal",
  eyebrow,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  icon?: IconName;
  tone?: SectionTone;
  /** A short label above the title, e.g. the area or the stage. */
  eyebrow?: ReactNode;
  className?: string;
}) {
  const menuIcon = useMenuIcon();
  const shown = icon ?? menuIcon;
  return (
    <div className={cn("mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between", className)}>
      <div className="flex min-w-0 items-start gap-4">
        {shown && <IconTile icon={shown} tone={tone} size="lg" className="mt-1" />}
        <div className="min-w-0">
          {eyebrow && <p className="mb-1 text-xs font-bold tracking-wide text-accent-800 uppercase">{eyebrow}</p>}
          <h1 className="text-3xl leading-tight font-bold text-balance sm:text-4xl">{title}</h1>
          {description && <p className="mt-1.5 max-w-2xl text-muted">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2 sm:pt-2">{actions}</div>}
    </div>
  );
}

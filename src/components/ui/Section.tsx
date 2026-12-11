"use client";

import { type ReactNode, useId } from "react";

import { Icon, type IconName } from "~/components/layout/Icon";
import { cn } from "~/lib/cn";

/*
 * The shared section design (theme "Logo teal with marigold"): every part of a page opens with a coloured icon tile and a
 * clear heading, and its content sits on its own surface. Use `Section` for a whole part of a page, `SectionHeading` when
 * the wrapper is custom, and `Panel` for a surface.
 */

export type SectionTone = "teal" | "marigold" | "rose";

const TILE: Record<SectionTone, string> = {
  teal: "bg-accent-100 text-accent-800",
  marigold: "bg-highlight-50 text-highlight-fg ring-1 ring-highlight/40",
  rose: "bg-rose-50 text-rose-800",
};

/** A coloured square holding an icon. Decorative: the heading next to it says what it is. */
export function IconTile({ icon, tone = "teal", size = "md", className }: { icon: IconName; tone?: SectionTone; size?: "sm" | "md" | "lg"; className?: string }) {
  const box = size === "sm" ? "size-8 rounded-lg" : size === "lg" ? "size-12 rounded-2xl" : "size-10 rounded-xl";
  const glyph = size === "sm" ? "size-4" : size === "lg" ? "size-6" : "size-5";
  return (
    <span aria-hidden="true" className={cn("inline-flex shrink-0 items-center justify-center", box, TILE[tone], className)}>
      <Icon name={icon} className={glyph} />
    </span>
  );
}

/** The heading row of a section: icon tile, heading, optional one-line description and actions on the right. */
export function SectionHeading({ id, icon, tone = "teal", title, description, actions, level = 2, size = "md", className }: {
  id?: string; icon?: IconName; tone?: SectionTone; title: ReactNode; description?: ReactNode; actions?: ReactNode; level?: 2 | 3;
  /** "lg" for the big sections of a landing page such as the home page. */
  size?: "md" | "lg"; className?: string;
}) {
  const H = level === 2 ? "h2" : "h3";
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-3", className)}>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {icon && <IconTile icon={icon} tone={tone} size={size === "lg" ? "lg" : level === 2 ? "md" : "sm"} />}
        <div className="min-w-0">
          <H id={id} className={cn("font-bold text-balance", size === "lg" ? "text-2xl sm:text-3xl" : level === 2 ? "text-2xl" : "text-lg")}>{title}</H>
          {description && <p className="text-sm text-muted">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** One part of a page: the heading row, then its content. Sections are spaced apart by the page (`grid gap-12`, or `mt-12`). */
export function Section({ id, icon, tone, title, description, actions, level, className, children }: {
  id?: string; icon?: IconName; tone?: SectionTone; title: ReactNode; description?: ReactNode; actions?: ReactNode; level?: 2 | 3; className?: string; children?: ReactNode;
}) {
  const generated = useId();
  const headingId = id ?? `section-${generated.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <section aria-labelledby={headingId} className={cn("scroll-mt-32", className)}>
      <SectionHeading id={headingId} icon={icon} tone={tone} title={title} description={description} actions={actions} level={level} />
      {children !== undefined && <div className="mt-4">{children}</div>}
    </section>
  );
}

const PANEL: Record<"white" | "teal" | "marigold" | "rose" | "muted", string> = {
  white: "border-neutral-200 bg-white",
  teal: "border-accent-100 bg-accent-50",
  marigold: "border-highlight/30 bg-highlight-50",
  rose: "border-rose-50 bg-rose-50/60",
  muted: "border-neutral-200 bg-surface",
};

/** A surface for a group of content: white by default, or a soft tint to make one thing stand out. */
export function Panel({ tone = "white", className, children, as: As = "div" }: { tone?: keyof typeof PANEL; className?: string; children: ReactNode; as?: "div" | "section" | "li" | "article" }) {
  return <As className={cn("rounded-2xl border p-5", PANEL[tone], className)}>{children}</As>;
}

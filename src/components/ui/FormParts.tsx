"use client";

import type { ReactNode } from "react";

import { Icon, type IconName } from "~/components/layout/Icon";
import { cn } from "~/lib/cn";
import { IconTile, type SectionTone } from "./Section";

/*
 * The shared form design: a form is split into groups (an icon tile and a title, then the fields), choices are cards or
 * pills instead of plain dropdowns where there are few of them, and the main button stays in view at the bottom.
 * The choices are real radio buttons inside labels, so keyboards and screen readers work as with any radio group.
 */

/** A group of fields with a coloured icon tile and a title (and a one-line hint). */
export function FormSection({ icon, tone = "teal", title, hint, children, className }: { icon: IconName; tone?: SectionTone; title: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <fieldset className={cn("grid gap-4 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5", className)}>
      <legend className="sr-only">{title}</legend>
      <div aria-hidden="true" className="flex items-center gap-3">
        <IconTile icon={icon} tone={tone} size="sm" />
        <div><p className="font-display text-lg leading-tight font-bold">{title}</p>{hint && <p className="text-xs text-muted">{hint}</p>}</div>
      </div>
      {children}
    </fieldset>
  );
}

const focusRing = "has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus";

/** One choice shown as a selectable card with an icon. */
export function ChoiceCard({ name, checked, onChange, icon, label, hint, compact }: { name: string; checked: boolean; onChange: () => void; icon: IconName; label: ReactNode; hint?: ReactNode; compact?: boolean }) {
  return (
    <label className={cn("flex min-h-tap cursor-pointer rounded-xl border-2 p-3 transition-colors", compact ? "flex-col items-center gap-2 text-center" : "items-start gap-3", focusRing,
      checked ? "border-accent bg-accent-50" : "border-neutral-200 bg-white hover:border-accent-200")}>
      <input type="radio" name={name} checked={checked} onChange={onChange} className="sr-only" />
      <span aria-hidden="true" className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-lg", checked ? "bg-accent text-accent-fg" : "bg-neutral-100 text-accent-800")}><Icon name={icon} className="size-4" /></span>
      <span className="min-w-0"><span className="block text-sm font-semibold">{label}</span>{hint && <span className="block text-xs text-muted">{hint}</span>}</span>
    </label>
  );
}

/** A set of choice cards, with a visible question. */
export function ChoiceCards<T extends string>({ legend, name, value, onChange, options, columns = 2, hideLegend, compact }: {
  legend: string; name: string; value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; hint?: ReactNode; icon: IconName }[]; columns?: 2 | 3 | 4; hideLegend?: boolean;
  /** Icon above a short label: for many small choices. */
  compact?: boolean;
}) {
  return (
    <fieldset>
      <legend className={cn("mb-2 text-sm font-semibold", hideLegend && "sr-only")}>{legend}</legend>
      <div className={cn("grid gap-2", columns === 2 ? "sm:grid-cols-2" : columns === 3 ? "sm:grid-cols-3" : "grid-cols-2 sm:grid-cols-4")}>
        {options.map((o) => <ChoiceCard key={o.value} name={name} checked={value === o.value} onChange={() => onChange(o.value)} icon={o.icon} label={o.label} hint={o.hint} compact={compact} />)}
      </div>
    </fieldset>
  );
}

/** A short set of choices shown as pills (e.g. lengths). */
export function ChoicePills<T extends string>({ legend, name, value, onChange, options, children, hideLegend }: {
  legend: string; name: string; value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; children?: ReactNode; hideLegend?: boolean;
}) {
  return (
    <fieldset>
      <legend className={cn("mb-2 text-sm font-semibold", hideLegend && "sr-only")}>{legend}</legend>
      <div className="flex flex-wrap items-center gap-2">
        {options.map((o) => (
          <label key={o.value} className={cn("inline-flex min-h-tap cursor-pointer items-center rounded-full border-2 px-4 text-sm font-semibold transition-colors", focusRing,
            value === o.value ? "border-accent bg-accent text-accent-fg" : "border-neutral-200 bg-white hover:border-accent-200")}>
            <input type="radio" name={name} className="sr-only" checked={value === o.value} onChange={() => onChange(o.value)} />{o.label}
          </label>
        ))}
        {children}
      </div>
    </fieldset>
  );
}

/** The bottom bar of a form in a dialog: a short note and the buttons, always in view while the form scrolls. */
export function DialogActions({ note, children }: { note?: ReactNode; children: ReactNode }) {
  return (
    <div className="sticky -bottom-4 -mx-4 -mb-4 flex flex-wrap items-center justify-end gap-3 border-t border-neutral-200 bg-white/95 px-4 py-3 backdrop-blur">
      {note && <p className="mr-auto text-xs text-muted">{note}</p>}
      {children}
    </div>
  );
}

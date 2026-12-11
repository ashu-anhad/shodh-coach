import type { HTMLAttributes, ReactNode } from "react";

import { cn } from "~/lib/cn";

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm sm:p-6", className)} {...rest} />;
}

export type Tone = "neutral" | "accent" | "success" | "warning" | "danger" | "marigold" | "rose";

const TONES: Record<Tone, string> = {
  neutral: "bg-neutral-100 text-neutral-700",
  accent: "bg-accent-50 text-accent-800",
  success: "bg-success-50 text-success-800",
  warning: "bg-warning-50 text-warning-800",
  danger: "bg-danger-50 text-danger-800",
  marigold: "bg-highlight-50 text-highlight-fg ring-1 ring-highlight/40",
  rose: "bg-rose-50 text-rose-800",
};

/** Small status label, e.g. "Paid", "Draft". */
export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold", TONES[tone], className)}>
      {children}
    </span>
  );
}

/** Rounded tag, e.g. course level or format. */
export function Pill({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-full px-3 py-1 text-sm font-medium", TONES[tone], className)}>
      {children}
    </span>
  );
}

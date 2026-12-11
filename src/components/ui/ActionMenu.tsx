"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";

import { cn } from "~/lib/cn";
import { buttonClasses, type ButtonSize } from "./Button";

export interface MenuAction {
  label: string;
  onSelect: () => void;
  /** Shown under the label in smaller text. */
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
}

/**
 * A "More" button that shows a short list of actions (disclosure pattern: a button with aria-expanded and a list of buttons).
 * Escape or a click outside closes it and focus returns to the button.
 */
export function ActionMenu({ label, srLabel, actions, size = "md", align = "right", children }: {
  label?: string;
  /** Extra words for screen readers, e.g. the course title. */
  srLabel?: string;
  actions: MenuAction[];
  size?: ButtonSize;
  align?: "left" | "right";
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  if (actions.length === 0) return null;
  return (
    <div ref={root} className="relative inline-block">
      <button ref={button} type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className={buttonClasses({ variant: "secondary", size })}>
        {children ?? <>{label ?? "More"}<span aria-hidden="true">▾</span></>}
        {srLabel && <span className="sr-only"> {srLabel}</span>}
      </button>
      {open && (
        <ul id={id} className={cn("absolute z-30 mt-1 min-w-56 rounded-md border border-neutral-200 bg-white py-1 shadow-lg", align === "right" ? "right-0" : "left-0")}>
          {actions.map((a) => (
            <li key={a.label}>
              <button type="button" disabled={a.disabled} onClick={() => { setOpen(false); a.onSelect(); }}
                className={cn("flex min-h-tap w-full flex-col items-start px-4 py-2 text-left hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50", a.danger ? "text-danger-800" : "text-text")}>
                <span className="font-medium">{a.label}</span>
                {a.hint && <span className="text-xs text-muted">{a.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

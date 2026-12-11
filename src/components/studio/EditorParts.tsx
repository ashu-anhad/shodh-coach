"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { Button } from "~/components/ui/Button";
import type { EditorStep } from "~/lib/studio";

/*
 * Unsaved changes in the course editor. Each step reports whether it has changes; the editor marks that step in its
 * navigation and the browser warns before the page is left with changes still unsaved.
 */

type Dirty = Partial<Record<EditorStep, boolean>>;
const DirtyContext = createContext<{ dirty: Dirty; report: (step: EditorStep, value: boolean) => void } | null>(null);

export function DirtyProvider({ children }: { children: ReactNode }) {
  const [dirty, setDirty] = useState<Dirty>({});
  const report = useCallback((step: EditorStep, value: boolean) => setDirty((d) => (!!d[step] === value ? d : { ...d, [step]: value })), []);
  const any = Object.values(dirty).some(Boolean);
  useEffect(() => {
    if (!any) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [any]);
  const value = useMemo(() => ({ dirty, report }), [dirty, report]);
  return <DirtyContext.Provider value={value}>{children}</DirtyContext.Provider>;
}

export const useDirtyState = () => useContext(DirtyContext)?.dirty ?? {};

/** A step tells the editor whether it has unsaved changes. Outside the editor it does nothing. */
export function useReportDirty(step: EditorStep, value: boolean) {
  const ctx = useContext(DirtyContext);
  const report = ctx?.report;
  useEffect(() => { report?.(step, value); }, [report, step, value]);
  useEffect(() => () => report?.(step, false), [report, step]);
}

/** The save bar at the bottom of a step: stays in view while the step has unsaved changes. */
export function SaveBar({ dirty, busy, label, onDiscard, type = "submit", onSave }: { dirty: boolean; busy: boolean; label: string; onDiscard?: () => void; type?: "submit" | "button"; onSave?: () => void }) {
  return (
    <div className={`z-10 -mx-1 mt-2 flex flex-wrap items-center gap-3 border-t px-1 py-3 ${dirty ? "sticky bottom-0 border-accent-200 bg-accent-50/95 backdrop-blur-sm" : "border-neutral-200"}`}>
      <Button type={type} onClick={onSave} loading={busy} disabled={!dirty}>{label}</Button>
      {dirty && onDiscard && <Button type="button" variant="ghost" onClick={onDiscard}>Discard changes</Button>}
      <span role="status" className={`text-sm ${dirty ? "font-medium text-accent-800" : "text-muted"}`}>{dirty ? "You have unsaved changes" : "All changes saved"}</span>
    </div>
  );
}

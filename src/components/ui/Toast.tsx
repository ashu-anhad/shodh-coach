"use client";

import { useSyncExternalStore } from "react";

import { cn } from "~/lib/cn";
import { dismiss, type ToastKind, toastStore } from "~/lib/toast";

const KIND_CLASSES: Record<ToastKind, string> = {
  success: "border-success bg-success-50 text-success-800",
  error: "border-danger bg-danger-50 text-danger-800",
  info: "border-neutral-300 bg-white text-text",
};

/**
 * Renders toasts raised with `toast.success()` / `toast.error()` from `~/lib/toast`.
 * Mounted once in root. Errors are announced assertively, the rest politely.
 */
export function Toaster() {
  const items = useSyncExternalStore(toastStore.subscribe, toastStore.getSnapshot, toastStore.getServerSnapshot);
  const polite = items.filter((t) => t.kind !== "error");
  const assertive = items.filter((t) => t.kind === "error");

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4 md:bottom-6 md:items-end">
      {[
        { list: polite, live: "polite" as const, role: "status" },
        { list: assertive, live: "assertive" as const, role: "alert" },
      ].map(({ list, live, role }) => (
        <div key={live} role={role} aria-live={live} className="flex w-full flex-col items-center gap-2 md:items-end">
          {list.map((t) => (
            <div
              key={t.id}
              className={cn(
                "pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg border-l-4 p-3 shadow-lg",
                KIND_CLASSES[t.kind],
              )}
            >
              <p className="flex-1 text-sm font-medium">{t.message}</p>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="-m-2 inline-flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-neutral-900/5"
              >
                <span aria-hidden="true">×</span>
                <span className="sr-only">Dismiss</span>
              </button>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

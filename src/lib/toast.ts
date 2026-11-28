// A tiny global toast store so any module (components, query handlers) can call `toast.success("Saved")`.
// `<Toaster />` (components/ui/Toast.tsx) renders it.

export type ToastKind = "success" | "error" | "info";
export interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

const DURATION_MS: Record<ToastKind, number> = { success: 4000, info: 5000, error: 7000 };

const NO_TOASTS: ToastItem[] = []; // one shared array: React requires a stable server snapshot
let items: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function emit() {
  for (const listener of listeners) listener();
}

function push(kind: ToastKind, message: string): number {
  // Same message already showing: don't stack duplicates (e.g. several failing queries).
  const existing = items.find((t) => t.kind === kind && t.message === message);
  if (existing) return existing.id;
  const id = nextId++;
  items = [...items, { id, kind, message }];
  timers.set(
    id,
    setTimeout(() => dismiss(id), DURATION_MS[kind]),
  );
  emit();
  return id;
}

export function dismiss(id: number) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  items = items.filter((t) => t.id !== id);
  emit();
}

export const toast = {
  success: (message: string) => push("success", message),
  error: (message: string) => push("error", message),
  info: (message: string) => push("info", message),
  dismiss,
};

export const toastStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getSnapshot: () => items,
  getServerSnapshot: (): ToastItem[] => NO_TOASTS,
};

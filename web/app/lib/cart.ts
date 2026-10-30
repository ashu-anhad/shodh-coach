import { useCallback, useSyncExternalStore } from "react";

// The cart is a list of item references only. The server prices everything at order creation
// (module 07); the client never sends prices.
export type CartItemType = "course" | "bundle";
export interface CartItem {
  type: CartItemType;
  id: string;
}

export const CART_KEY = "oa_cart";
const EMPTY: CartItem[] = [];

function isCartItem(value: unknown): value is CartItem {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (v.type === "course" || v.type === "bundle") && typeof v.id === "string" && v.id !== "";
}

export function readCart(): CartItem[] {
  try {
    const raw = window.localStorage.getItem(CART_KEY);
    if (!raw) return EMPTY;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isCartItem) : EMPTY;
  } catch {
    // No storage (private mode, SSR/pre-render) or corrupt JSON: treat as empty.
    return EMPTY;
  }
}

const listeners = new Set<() => void>();
let snapshot: CartItem[] | null = null;

function writeCart(items: CartItem[]) {
  try {
    window.localStorage.setItem(CART_KEY, JSON.stringify(items));
  } catch {
    // Storage full or blocked: keep the in-memory cart for this page view.
  }
  snapshot = items;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === CART_KEY) {
      snapshot = readCart();
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function getSnapshot(): CartItem[] {
  if (snapshot === null) snapshot = readCart();
  return snapshot;
}

const same = (a: CartItem, b: CartItem) => a.type === b.type && a.id === b.id;

export function useCart() {
  const items = useSyncExternalStore(subscribe, getSnapshot, () => EMPTY);

  const add = useCallback((item: CartItem) => {
    const current = getSnapshot();
    if (!current.some((i) => same(i, item))) writeCart([...current, item]);
  }, []);
  const remove = useCallback((item: CartItem) => {
    writeCart(getSnapshot().filter((i) => !same(i, item)));
  }, []);
  const clear = useCallback(() => writeCart([]), []);
  const has = useCallback((item: CartItem) => items.some((i) => same(i, item)), [items]);

  return { items, count: items.length, add, remove, clear, has };
}

/** Tests only: forget the cached snapshot so the next read comes from storage. */
export function resetCartCache() {
  snapshot = null;
}

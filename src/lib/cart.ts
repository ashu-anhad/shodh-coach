import { toast } from "./toast";
import { mutate } from "./store";
import { useAppState } from "./hooks";
import type { CartItem } from "./types";

const EMPTY: CartItem[] = [];
const keyOf = (userId: string | null) => userId ?? "anon";

/** The current cart: the signed-in user's, or the anonymous one (merged into the user's on login). */
export function useCart() {
  const carts = useAppState((s) => s.carts);
  const userId = useAppState((s) => s.sessionUserId);
  const items = carts[keyOf(userId)] ?? EMPTY;
  return { items, count: items.length };
}

export function addToCart(item: CartItem) {
  mutate((d) => {
    const key = keyOf(d.sessionUserId);
    const items = d.carts[key] ?? [];
    if (!items.some((i) => i.type === item.type && i.id === item.id)) items.push(item);
    d.carts[key] = items;
  });
  toast.success("Added to your cart");
}

export function removeFromCart(item: CartItem) {
  mutate((d) => {
    const key = keyOf(d.sessionUserId);
    d.carts[key] = (d.carts[key] ?? []).filter((i) => !(i.type === item.type && i.id === item.id));
  });
}

export function clearCart() {
  mutate((d) => {
    d.carts[keyOf(d.sessionUserId)] = [];
  });
}

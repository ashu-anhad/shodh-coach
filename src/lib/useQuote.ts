"use client";

import { useEffect, useMemo, useState } from "react";

import { api } from "./api/client";
import { API_MODE } from "./api/mode";
import { useAppState } from "./hooks";
import { quote, type CheckoutItem, type Quote } from "./pricing";

/**
 * The price of a cart. In demo mode it is worked out in the browser. With the backend the server's quote is shown, because
 * coupons, ownership and prices are checked there; a local estimate without the coupon fills the moment before it arrives.
 */
export function useQuote(userId: string | null, items: CheckoutItem[], coupon: string | undefined, now: number | null): Quote {
  const app = useAppState((s) => s);
  const local = useMemo(() => quote(app, userId, items, API_MODE ? undefined : coupon, new Date(now ?? 0)), [app, userId, items, coupon, now]);
  const key = JSON.stringify([userId, items, coupon ?? ""]);
  const [server, setServer] = useState<{ key: string; q: Quote } | null>(null);
  useEffect(() => {
    if (!API_MODE || !items.length) return;
    let live = true;
    const timer = setTimeout(() => {
      api<{ quote: Quote }>("POST", "/api/checkout/quote", { items, couponCode: coupon || undefined })
        .then((r) => { if (live) setServer({ key, q: r.quote }); })
        .catch(() => undefined);
    }, 150);
    return () => { live = false; clearTimeout(timer); };
    // `key` stands for items, coupon and user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return API_MODE && server?.key === key ? server.q : local;
}

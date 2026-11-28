"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";

import { OrderSummary } from "~/components/commerce/OrderSummary";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/EmptyState";
import { Input } from "~/components/ui/fields";
import { site } from "~/config/site";
import { removeFromCart, useCart } from "~/lib/cart";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { quote } from "~/lib/pricing";
import { useNow } from "~/lib/useNow";

function Cart() {
  const router = useRouter();
  const params = useSearchParams();
  const { items } = useCart();
  const { user } = useCurrentUser();
  const app = useAppState((s) => s);
  const now = useNow(60_000);
  const applied = params.get("coupon") ?? "";
  const [code, setCode] = useState(applied);

  const q = useMemo(() => quote(app, user?.id ?? null, items, applied || undefined, new Date(now ?? 0)), [app, user, items, applied, now]);
  const setCoupon = (value: string) => router.replace(value ? `/cart?coupon=${encodeURIComponent(value)}` : "/cart", { scroll: false });

  return (
    <>
      <PageTitle>Cart</PageTitle>
      <PageHeader title="Your cart" />
      {q.lines.length === 0 ? (
        <EmptyState title="Your cart is empty" description={q.notices[0] ?? "Add a course or bundle to get started."} action={<Button href="/courses">Browse courses</Button>} />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
          <section aria-label="Items" className="rounded-lg border border-neutral-200 bg-white p-4">
            {q.notices.length > 0 && <ul role="status" className="mb-3 grid gap-1 rounded-md bg-warning-50 p-3 text-sm">{q.notices.map((n) => <li key={n}>{n}</li>)}</ul>}
            <OrderSummary lines={q.lines} subtotalPaise={q.subtotalPaise} discountPaise={q.discountPaise} totalPaise={q.totalPaise} couponCode={q.coupon?.code} sellerStateCode={site.seller.stateCode} onRemove={(l) => removeFromCart({ type: l.type as "course" | "bundle" | "session", id: l.id })} />
          </section>
          <aside aria-label="Checkout" className="h-fit rounded-xl border border-neutral-200 bg-white p-4">
            <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); setCoupon(code.trim().toUpperCase()); }}>
              <Input label="Coupon code" value={code} onChange={(e) => setCode(e.target.value)} error={q.couponError?.message} hint={q.coupon ? `${q.coupon.code} applied` : undefined} />
              <div className="flex gap-2"><Button type="submit" variant="secondary" size="sm">Apply</Button>{applied && <Button type="button" variant="ghost" size="sm" onClick={() => { setCode(""); setCoupon(""); }}>Remove coupon</Button>}</div>
            </form>
            <Button className="mt-4" fullWidth href={`/checkout${q.coupon ? `?coupon=${q.coupon.code}` : ""}`}>Checkout · {user ? "" : "log in to continue"}</Button>
            <p className="mt-2 text-xs text-muted">All prices include GST. You choose your state and add a GSTIN at checkout.</p>
          </aside>
        </div>
      )}
    </>
  );
}

export default function CartPage() {
  return <Suspense fallback={null}><Cart /></Suspense>;
}

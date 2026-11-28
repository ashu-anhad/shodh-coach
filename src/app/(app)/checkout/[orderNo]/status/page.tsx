"use client";

import { useParams } from "next/navigation";
import { useState } from "react";

import { PayModal } from "~/components/commerce/PayModal";
import { NotFoundPage } from "~/components/layout/ErrorPages";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { formatPaise } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { errorMessage } from "~/lib/services/base";
import { refreshOrder } from "~/lib/services/orders";

export default function OrderStatusPage() {
  const { orderNo } = useParams<{ orderNo: string }>();
  const { user } = useCurrentUser();
  const order = useAppState((s) => s.orders.find((o) => o.orderNo === orderNo && o.userId === user?.id));
  const [pay, setPay] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  if (!order) return <NotFoundPage />;

  const processing = order.status === "pending" && !!order.paymentRef && !order.failureReason;
  const failed = order.status === "pending" && !!order.failureReason;
  const first = order.items[0];
  const next = order.items.some((i) => i.type === "course" || i.type === "bundle") ? { href: "/dashboard", label: "Go to My Learning" } : order.items.some((i) => i.type === "membership") ? { href: "/membership", label: "View your membership" } : order.items.some((i) => i.type === "mentoring") ? { href: "/mentoring", label: "View my mentoring" } : { href: "/sessions", label: "View my sessions" };

  return (
    <div className="mx-auto max-w-xl rounded-xl border border-neutral-200 bg-white p-6 text-center">
      <PageTitle>{`Order ${order.orderNo}`}</PageTitle>
      <div role="status" aria-live="polite">
        {order.status === "paid" && <><h1 className="text-2xl font-semibold text-success">{order.totalPaise ? "Payment received" : "You are enrolled"}</h1><p className="mt-2">Order {order.orderNo}{first && <> · {first.title}{order.items.length > 1 && ` and ${order.items.length - 1} more`}</>}</p>{order.totalPaise > 0 && <p className="text-muted">{formatPaise(order.totalPaise)} paid. A confirmation email is in the mock mailbox.</p>}</>}
        {processing && <><h1 className="text-2xl font-semibold">Payment is processing</h1><p className="mt-2 text-muted">Your bank has not confirmed yet. Do not pay again. Check the status in a moment.</p></>}
        {failed && <><h1 className="text-2xl font-semibold text-danger">Payment did not go through</h1><p className="mt-2">{order.failureReason}</p></>}
        {order.status === "pending" && !processing && !failed && <><h1 className="text-2xl font-semibold">Complete your payment</h1><p className="mt-2 text-muted">Order {order.orderNo} for {formatPaise(order.totalPaise)} is waiting for payment.</p></>}
        {(order.status === "refunded" || order.status === "partially_refunded") && <h1 className="text-2xl font-semibold">This order was refunded</h1>}
        {(order.status === "expired" || order.status === "failed") && <><h1 className="text-2xl font-semibold">This order has expired</h1><p className="mt-2 text-muted">It was not paid in time{order.failureReason ? ` (${order.failureReason.replace(/\.$/, "").toLowerCase()})` : ""}. Nothing was charged. Start again from your cart.</p></>}
      </div>
      {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {order.status === "paid" && <><Button href={next.href}>{next.label}</Button><Button variant="secondary" href={`/orders/${order.orderNo}`}>View order</Button></>}
        {processing && <Button loading={checking} onClick={async () => { setChecking(true); setError(""); try { await refreshOrder(order.id); } catch (e) { setError(errorMessage(e)); } finally { setChecking(false); } }}>Check payment status</Button>}
        {order.status === "pending" && !processing && <Button onClick={() => setPay(true)}>{failed ? "Try again" : "Pay now"}</Button>}
        {(order.status === "pending" || order.status === "expired" || order.status === "failed") && <Button variant="secondary" href="/cart">Back to cart</Button>}
      </div>
      <PayModal order={order} open={pay} onClose={() => setPay(false)} onDone={() => setPay(false)} />
    </div>
  );
}

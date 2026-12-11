"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";

import { ORDER_STATUS } from "~/components/commerce/orderStatus";
import { OrderSummary } from "~/components/commerce/OrderSummary";
import { NotFoundPage } from "~/components/layout/ErrorPages";
import { PageTitle } from "~/components/layout/PageTitle";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Textarea } from "~/components/ui/fields";
import { STATES } from "~/data/taxonomy";
import { refundCheckFor } from "~/lib/api/client";
import { API_MODE } from "~/lib/api/mode";
import { formatDateTime, formatPaise } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { DEFAULT_GST_BP, gstRegistered, refundEligibility } from "~/lib/pricing";
import { errorMessage } from "~/lib/services/base";
import { decideRefund, requestRefund } from "~/lib/services/refunds";
import { toast } from "~/lib/toast";
import { useNow } from "~/lib/useNow";

export default function OrderDetailPage() {
  const { orderNo } = useParams<{ orderNo: string }>();
  const { user } = useCurrentUser();
  const app = useAppState((s) => s);
  const now = useNow(60_000);
  const order = app.orders.find((o) => o.orderNo === orderNo && o.userId === user?.id);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const refunds = useMemo(() => app.refunds.filter((r) => r.orderId === order?.id), [app.refunds, order]);
  if (!order) return <NotFoundPage />;

  // With the backend, the server's reading of the refund policy is shown; it is checked again when a refund is requested.
  const check = (API_MODE && refundCheckFor(order.id)) || refundEligibility(app, order, new Date(now ?? 0));
  const seller = order.seller ?? app.settings.tax;
  const status = ORDER_STATUS[order.status];
  const lines = order.items.map((i) => ({ key: `${i.type}:${i.id}`, type: i.type, id: i.id, title: i.title, subtitle: i.type, unitPaise: i.unitPaise, discountPaise: i.discountPaise, totalPaise: i.totalPaise, gstRateBp: gstRegistered(seller) ? (i.gstRateBp ?? DEFAULT_GST_BP) : 0, href: "/orders" }));
  const stateName = STATES.find((s) => s.code === order.billing.stateCode)?.name ?? order.billing.stateCode;
  const canRequest = now !== null && check.refundablePaise > 0 && !refunds.some((r) => r.status === "requested");
  const pendingRefund = refunds.find((r) => r.status === "requested");

  return (
    <>
      <PageTitle>{`Order ${order.orderNo}`}</PageTitle>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted"><Link href="/orders" className="underline">Orders</Link></nav>
      <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-semibold">Order {order.orderNo}</h1><Badge tone={status.tone}>{status.label}</Badge></div>
      <p className="mt-1 text-sm text-muted">Placed {formatDateTime(order.createdAt)}{order.paidAt && <> · paid {formatDateTime(order.paidAt)} via {order.method}</>}{order.paymentRef && <> · ref {order.paymentRef}</>}</p>

      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_20rem]">
        <section aria-labelledby="items" className="rounded-lg border border-neutral-200 bg-white p-4">
          <h2 id="items" className="mb-2 font-semibold">Items</h2>
          <OrderSummary lines={lines} subtotalPaise={order.subtotalPaise} discountPaise={order.discountPaise} totalPaise={order.totalPaise} couponCode={order.couponCode} buyerStateCode={order.billing.stateCode} sellerStateCode={seller.stateCode} />
          {order.refundedPaise ? <p className="mt-3 text-sm">Refunded so far: <strong>{formatPaise(order.refundedPaise)}</strong></p> : null}
          {order.status === "pending" && <Button className="mt-3" href={`/checkout/${order.orderNo}/status`}>{order.failureReason ? "Retry payment" : "Complete payment"}</Button>}
        </section>

        <aside className="grid h-fit gap-4" aria-label="Billing and invoice">
          <div className="rounded-lg border border-neutral-200 bg-white p-4 text-sm">
            <h2 className="font-semibold">Billed to</h2>
            <p className="mt-1">{order.billing.name}<br />{order.billing.address}<br />{stateName}{order.billing.gstin && <><br />GSTIN {order.billing.gstin}</>}</p>
            {order.invoiceNo ? <Button className="mt-3" size="sm" href={`/orders/${order.orderNo}/invoice`}>View invoice {order.invoiceNo}</Button> : <p className="mt-2 text-muted">{order.totalPaise === 0 ? "No invoice for a free order." : "The invoice is issued once the payment is confirmed."}</p>}
          </div>
        </aside>
      </div>

      {order.status !== "pending" && order.totalPaise > 0 && (
        <section aria-labelledby="refund" className="mt-8 max-w-2xl rounded-lg border border-neutral-200 bg-white p-4">
          <h2 id="refund" className="text-lg font-semibold">Refunds</h2>
          <ul className="mt-2 grid gap-1 text-sm">
            {check.items.map((i) => <li key={i.key}><span className={i.eligible ? "text-success" : "text-muted"}>{i.eligible ? "Eligible" : "Not eligible"}</span> · {i.title}: {i.reason}</li>)}
          </ul>
          {refunds.map((r) => (
            <div key={r.id} className="mt-3 rounded-md bg-neutral-50 p-3 text-sm">
              <p><Badge tone={r.status === "approved" ? "success" : r.status === "rejected" ? "danger" : "warning"}>{r.status}</Badge> {formatPaise(r.amountPaise)} requested {formatDateTime(r.createdAt, "date")}</p>
              <p className="mt-1 text-muted">“{r.reason}”</p>
              {r.creditNoteNo && <p className="mt-1">Credit note {r.creditNoteNo}{API_MODE && <> · <a className="underline" href={`/api/refunds/${r.id}/credit-note`} download>Download PDF</a></>}</p>}
              {r.note && <p className="mt-1">{r.note}</p>}
            </div>
          ))}
          {canRequest && (
            <form noValidate className="mt-4 grid gap-2" onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError("");
              try { await requestRefund(order.id, reason); setReason(""); toast.success("Refund requested"); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
            }}>
              {error && <p role="alert" className="text-sm text-danger">{error}</p>}
              <Textarea label={`Why do you want a refund of ${formatPaise(check.refundablePaise)}?`} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
              <Button type="submit" variant="secondary" className="self-start" loading={busy}>Request refund</Button>
            </form>
          )}
          {!canRequest && check.refundablePaise === 0 && !pendingRefund && refunds.length === 0 && <p className="mt-3 text-sm text-muted">This order is outside the refund policy. If something went wrong, <Link className="underline" href="/contact">contact support</Link>.</p>}
          {pendingRefund && !API_MODE && (
            <details className="mt-4 rounded-md border border-dashed border-neutral-300 p-3 text-sm">
              <summary className="cursor-pointer font-medium">Prototype: act as finance</summary>
              <p className="mt-1 text-muted">The real decision is made in the admin refunds screen (round 7).</p>
              <div className="mt-2 flex gap-2"><Button size="sm" onClick={() => decideRefund(pendingRefund.id, true)}>Approve refund</Button><Button size="sm" variant="secondary" onClick={() => decideRefund(pendingRefund.id, false, "Not approved under the refund policy.")}>Reject</Button></div>
            </details>
          )}
        </section>
      )}
    </>
  );
}

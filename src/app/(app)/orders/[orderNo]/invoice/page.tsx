"use client";

import Link from "next/link";
import { useParams } from "next/navigation";

import { NotFoundPage } from "~/components/layout/ErrorPages";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button, buttonClasses } from "~/components/ui/Button";
import { STATES } from "~/data/taxonomy";
import { API_MODE } from "~/lib/api/mode";
import { formatDateTime, formatPaise } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { gstRegistered, gstSplit, sumGst } from "~/lib/pricing";

/**
 * GST tax invoice (FR-REF-05): sequential number, seller GSTIN, SAC, place of supply, CGST+SGST or IGST, buyer GSTIN.
 * A seller with no GSTIN issues a bill of supply instead: no GSTIN and no GST columns.
 */
export default function InvoicePage() {
  const { orderNo } = useParams<{ orderNo: string }>();
  const { user } = useCurrentUser();
  const order = useAppState((s) => s.orders.find((o) => o.orderNo === orderNo && o.userId === user?.id));
  const refunds = useAppState((s) => s.refunds);
  const currentTax = useAppState((s) => s.settings.tax);
  if (!order || !order.invoiceNo) return <NotFoundPage />;
  // An issued invoice keeps the seller details of the day it was issued (the server stores them with the order).
  const tax = order.seller ?? currentTax;

  const registered = gstRegistered(tax);
  const same = order.billing.stateCode === tax.stateCode;
  const rows = order.items.map((i) => ({ item: i, gst: gstSplit(i.totalPaise, registered ? (i.gstRateBp ?? tax.defaultRateBp) : 0, same) }));
  const total = sumGst(rows.map((r) => r.gst));
  const place = STATES.find((s) => s.code === order.billing.stateCode)?.name ?? order.billing.stateCode;
  const credits = refunds.filter((r) => r.orderId === order.id && r.status === "approved");

  return (
    <>
      <PageTitle>{`${registered ? "Invoice" : "Bill"} ${order.invoiceNo}`}</PageTitle>
      <div className="no-print mb-4 flex flex-wrap gap-2">{API_MODE ? <a className={buttonClasses({})} href={`/api/orders/${order.id}/invoice`} download>Download PDF</a> : <Button onClick={() => window.print()}>Print or save as PDF</Button>}<Button variant="secondary" href={`/orders/${order.orderNo}`}>Back to order</Button></div>
      <article className="max-w-3xl rounded-lg border border-neutral-300 bg-white p-6 text-sm">
        <header className="flex flex-wrap justify-between gap-4 border-b border-neutral-200 pb-4">
          <div><h1 className="text-xl font-semibold">{registered ? "Tax invoice" : "Bill of supply"}</h1><p className="mt-1">{tax.legalName}<br />{tax.address}<br />{registered ? `GSTIN ${tax.gstin}` : "Not registered under GST"}</p></div>
          <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-1"><dt className="text-muted">{registered ? "Invoice no" : "Bill no"}</dt><dd className="font-medium">{order.invoiceNo}</dd><dt className="text-muted">Date</dt><dd>{formatDateTime(order.paidAt ?? order.createdAt, "date")}</dd><dt className="text-muted">Order</dt><dd>{order.orderNo}</dd></dl>
        </header>
        <section className="grid gap-1 border-b border-neutral-200 py-4"><h2 className="font-semibold">Billed to</h2><p>{order.billing.name}<br />{order.billing.address}{order.billing.gstin && <><br />GSTIN {order.billing.gstin}</>}</p><p><span className="text-muted">Place of supply:</span> {place} ({order.billing.stateCode})</p></section>
        <div className="overflow-x-auto">
          <table className="mt-4 w-full text-left">
            <caption className="sr-only">Invoice lines</caption>
            <thead><tr className="border-b border-neutral-300"><th scope="col" className="py-1 pr-2">Description</th><th scope="col" className="px-2">SAC</th>{registered && <><th scope="col" className="px-2 text-right">Taxable</th>{same ? <><th scope="col" className="px-2 text-right">CGST 9%</th><th scope="col" className="px-2 text-right">SGST 9%</th></> : <th scope="col" className="px-2 text-right">IGST 18%</th>}</>}<th scope="col" className="pl-2 text-right">Total</th></tr></thead>
            <tbody>{rows.map(({ item, gst }) => <tr key={`${item.type}:${item.id}`} className="border-b border-neutral-100"><td className="py-1 pr-2">{item.title}</td><td className="px-2">{tax.sac}</td>{registered && <><td className="px-2 text-right">{formatPaise(gst.taxablePaise)}</td>{same ? <><td className="px-2 text-right">{formatPaise(gst.cgstPaise)}</td><td className="px-2 text-right">{formatPaise(gst.sgstPaise)}</td></> : <td className="px-2 text-right">{formatPaise(gst.igstPaise)}</td>}</>}<td className="pl-2 text-right">{formatPaise(item.totalPaise)}</td></tr>)}</tbody>
            <tfoot><tr className="font-semibold"><td className="pt-2" colSpan={2}>{registered ? "Total (GST included)" : "Total"}</td>{registered && <><td className="px-2 pt-2 text-right">{formatPaise(total.taxablePaise)}</td>{same ? <><td className="px-2 pt-2 text-right">{formatPaise(total.cgstPaise)}</td><td className="px-2 pt-2 text-right">{formatPaise(total.sgstPaise)}</td></> : <td className="px-2 pt-2 text-right">{formatPaise(total.igstPaise)}</td>}</>}<td className="pt-2 pl-2 text-right">{formatPaise(order.totalPaise)}</td></tr></tfoot>
          </table>
        </div>
        {!registered && <p className="mt-2 text-muted">The supplier is not registered under GST, so no GST is charged.</p>}
        {order.discountPaise > 0 && <p className="mt-2 text-muted">Coupon {order.couponCode}: discount of {formatPaise(order.discountPaise)} already applied above.</p>}
        {credits.map((c) => <p key={c.id} className="mt-3 rounded bg-neutral-50 p-2">Credit note {c.creditNoteNo}: {formatPaise(c.amountPaise)} refunded on {formatDateTime(c.decidedAt ?? c.createdAt, "date")}.</p>)}
        <p className="mt-6 text-xs text-muted">Placeholder seller details until the CA confirms the registered entity. <Link href="/legal/refund" className="underline">Refund policy</Link>.</p>
      </article>
    </>
  );
}

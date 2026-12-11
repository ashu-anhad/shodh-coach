"use client";

import { useMemo, useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { type Col, DataTable } from "~/components/admin/DataTable";
import { FlaggedPayments } from "~/components/admin/FlaggedPayments";
import { ORDER_STATUS } from "~/components/commerce/orderStatus";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { Input, Select } from "~/components/ui/fields";
import { API_MODE } from "~/lib/api/mode";
import { formatDateTime, formatPaise } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { can } from "~/lib/permissions";
import { reconcileOrder, recordOfflinePayment, resendInvoice } from "~/lib/services/admin";
import type { Order } from "~/lib/types";
import { DialogActions, FormSection } from "~/components/ui/FormParts";

type Row = Order & { learnerName?: string };

function OfflineForm({ onDone }: { onDone: () => void }) {
  const app = useAppState((s) => s);
  const run = useAction();
  const [email, setEmail] = useState("");
  const [item, setItem] = useState("");
  const [amount, setAmount] = useState("");
  const [ref, setRef] = useState("");
  const [error, setError] = useState("");
  const options = [...app.courses.filter((c) => c.status === "published").map((c) => ({ value: `course:${c.id}`, label: `Course: ${c.title}` })), ...app.bundles.filter((b) => b.status === "published").map((b) => ({ value: `bundle:${b.id}`, label: `Bundle: ${b.title}` }))];
  return (
    <form noValidate className="grid gap-3" onSubmit={async (e) => {
      e.preventDefault();
      setError("");
      const [type, id] = item.split(":");
      if (await run(() => recordOfflinePayment({ email, items: [{ type: type as "course" | "bundle", id }], amountPaise: Math.round(Number(amount) * 100), reference: ref }), "Payment recorded and access granted", setError)) onDone();
    }}>
      {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
      <FormSection icon="user" tone="teal" title="Who and what">
      <Input label="Learner's email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <Select label="Course or bundle" value={item} onChange={(e) => setItem(e.target.value)} placeholder="Choose" options={options} />
      </FormSection>
      <FormSection icon="receipt" tone="marigold" title="Payment received">
      <div className="grid gap-4 sm:grid-cols-2">
      <Input label="Amount received (₹, including GST)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <Input label="Bank reference or receipt number" value={ref} onChange={(e) => setRef(e.target.value)} />
      </div>
      </FormSection>
      <DialogActions><Button type="submit">Record payment</Button></DialogActions>
    </form>
  );
}

export default function AdminOrdersPage() {
  const { user } = useCurrentUser();
  const orders = useAppState((s) => s.orders);
  const users = useAppState((s) => s.users);
  const run = useAction();
  const [status, setStatus] = useState("");
  const [offline, setOffline] = useState(false);
  const [open, setOpen] = useState<Row | null>(null);
  const [from, setFrom] = useState("");
  const rows = useMemo(() => (API_MODE ? [] : orders.filter((o) => (!status || o.status === status) && (!from || o.createdAt.slice(0, 10) >= from)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))), [orders, status, from]);
  const manage = !!user && can(user, "order.manage");
  const name = (o: Row) => o.learnerName ?? users.find((u) => u.id === o.userId)?.fullName ?? o.userId;
  // The open order, kept fresh from the store in the demo; in API mode the row as listed (the modal closes after a change).
  const detail = open && !API_MODE ? orders.find((o) => o.id === open.id) : open;

  const columns: Col<Row>[] = [
    { key: "no", header: "Order", render: (o) => <button type="button" className="min-h-tap font-medium underline" onClick={() => setOpen(o)}>{o.orderNo}</button>, value: (o) => o.orderNo },
    { key: "date", header: "Date", render: (o) => formatDateTime(o.createdAt, "date"), value: (o) => o.createdAt.slice(0, 10) },
    { key: "learner", header: "Learner", render: name, value: name },
    { key: "i", header: "Items", render: (o) => o.items.map((i) => i.title).join(", ") },
    { key: "method", header: "Method", render: (o) => o.method ?? "", value: (o) => o.method ?? "" },
    { key: "total", header: "Total", align: "right", render: (o) => formatPaise(o.totalPaise), value: (o) => o.totalPaise / 100 },
    { key: "status", header: "Status", render: (o) => <Badge tone={ORDER_STATUS[o.status].tone}>{ORDER_STATUS[o.status].label}</Badge>, value: (o) => o.status },
  ];

  return (
    <AdminPage title="Orders" description="Payments, invoices and offline payments." permission={["order.view"]} actions={manage ? <Button onClick={() => setOffline(true)}>Record offline payment</Button> : undefined}>
      {API_MODE && <FlaggedPayments manage={manage} />}
      <DataTable rows={rows} columns={columns} rowKey={(o) => o.id} caption="Orders" csvName="orders" searchText={(o) => `${o.orderNo} ${name(o)} ${o.billing.email} ${o.paymentRef ?? ""}`} server={API_MODE ? { kind: "orders", filters: { status, from } } : undefined}
        filters={<><Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All" options={Object.entries(ORDER_STATUS).map(([value, v]) => ({ value, label: v.label }))} /><Input label="Placed since" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></>} />
      <Modal size="lg" open={!!detail} onClose={() => setOpen(null)} title={detail ? `Order ${detail.orderNo}` : ""} description={detail ? `${name(detail)} · ${detail.billing.email}` : ""}>
        {detail && (
          <div className="grid gap-3 text-sm">
            <ul className="grid gap-1">{detail.items.map((i) => <li key={`${i.type}:${i.id}`}>{i.title}: {formatPaise(i.totalPaise)}</li>)}</ul>
            <p>Total {formatPaise(detail.totalPaise)}{detail.couponCode && <> · coupon {detail.couponCode}</>} · {ORDER_STATUS[detail.status].label}{detail.method && <> · {detail.method}</>}{detail.paymentRef && <> · ref {detail.paymentRef}</>}</p>
            {detail.invoiceNo && <p>Invoice {detail.invoiceNo}</p>}
            {detail.failureReason && <p className="text-danger">{detail.failureReason}</p>}
            {manage && <div className="flex flex-wrap gap-2">
              {detail.invoiceNo && <Button size="sm" variant="secondary" onClick={() => run(() => resendInvoice(detail.id), "Invoice sent")}>Resend invoice</Button>}
              {(detail.status === "pending" || (API_MODE && (detail.status === "expired" || detail.status === "failed"))) && <Button size="sm" onClick={async () => { if (await run(() => reconcileOrder(detail.id), "Order reconciled and fulfilled")) setOpen(null); }}>Reconcile now</Button>}
            </div>}
          </div>
        )}
      </Modal>
      <Modal size="lg" open={offline} onClose={() => setOffline(false)} title="Record offline payment" description="For payments taken outside the site. An invoice is issued and access is granted."><OfflineForm onDone={() => setOffline(false)} /></Modal>
    </AdminPage>
  );
}

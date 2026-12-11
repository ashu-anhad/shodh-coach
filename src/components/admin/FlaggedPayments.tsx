"use client";

import { useCallback, useEffect, useState } from "react";

import { useAction } from "~/components/admin/AdminPage";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { Input } from "~/components/ui/fields";
import { loadAdminCommerce } from "~/lib/api/client";
import { formatDateTime, formatPaise } from "~/lib/format";
import { resolveFlaggedPayment } from "~/lib/services/admin";
import { DialogActions, FormSection } from "~/components/ui/FormParts";

type Flagged = Awaited<ReturnType<typeof loadAdminCommerce>>["flaggedPayments"][number];

const REASON: Record<string, string> = {
  needs_refund: "Paid, but the order gave nothing new (paid twice, or after it was replaced)",
  amount_mismatch: "Amount differs from the order total; nothing was given",
};

/**
 * API mode: captured payments the system would not fulfil. Finance refunds each one in the Razorpay dashboard, then marks it
 * here with the refund id (see docs/runbooks/payment-reconciliation.md).
 */
export function FlaggedPayments({ manage }: { manage: boolean }) {
  const run = useAction();
  const [items, setItems] = useState<Flagged[] | null>(null);
  const [open, setOpen] = useState<Flagged | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const refresh = useCallback(() => loadAdminCommerce().then((r) => setItems(r.flaggedPayments), () => setItems([])), []);
  useEffect(() => { void refresh(); }, [refresh]);

  if (!items?.length) return null;
  return (
    <section aria-labelledby="flagged-title" className="mb-6 rounded-lg border border-warning bg-warning-50 p-4">
      <h2 id="flagged-title" className="font-semibold">Payments needing a refund ({items.length})</h2>
      <p className="mt-1 text-sm text-muted">Refund each in the Razorpay dashboard, then mark it here.</p>
      <ul className="mt-3 grid gap-2 text-sm">
        {items.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium">{formatPaise(p.amountPaise)}</span>
            <span>Order {p.orderNo}</span>
            <span className="text-muted">{p.providerPaymentId} · {formatDateTime(p.createdAt)}</span>
            <span>{REASON[p.status] ?? p.status}</span>
            {manage && <Button size="sm" variant="secondary" onClick={() => { setOpen(p); setNote(""); setError(""); }}>Mark refunded</Button>}
          </li>
        ))}
      </ul>
      <Modal size="lg" open={!!open} onClose={() => setOpen(null)} title="Mark as refunded" description={open ? `${formatPaise(open.amountPaise)} · ${open.providerPaymentId} · order ${open.orderNo}` : ""}>
        <form noValidate className="grid gap-4" onSubmit={async (e) => {
          e.preventDefault();
          if (open && (await run(() => resolveFlaggedPayment(open.id, note), "Payment marked as refunded", setError))) { setOpen(null); await refresh(); }
        }}>
          {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
          <FormSection icon="receipt" tone="teal" title="What was done"><Input label="What was done (for example the Razorpay refund id)" value={note} onChange={(e) => setNote(e.target.value)} /></FormSection>
          <DialogActions><Button type="button" variant="ghost" onClick={() => setOpen(null)}>Cancel</Button><Button type="submit">Mark refunded</Button></DialogActions>
        </form>
      </Modal>
    </section>
  );
}

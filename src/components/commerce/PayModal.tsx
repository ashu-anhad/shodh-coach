"use client";

import { useState } from "react";

import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { formatPaise } from "~/lib/format";
import { errorMessage } from "~/lib/services/base";
import { type GatewayOutcome, payOrder } from "~/lib/services/orders";
import type { Order } from "~/lib/types";

const OPTIONS: { outcome: GatewayOutcome; method: NonNullable<Order["method"]>; label: string; hint: string }[] = [
  { outcome: "success", method: "upi", label: "Pay with UPI", hint: "Test UPI: payment succeeds" },
  { outcome: "failure", method: "card", label: "Pay with card", hint: "Test card: the bank declines" },
  { outcome: "pending", method: "netbanking", label: "Pay with net banking", hint: "Test bank: payment stays pending" },
];

/** Stand-in for the Razorpay checkout window (test mode). The three buttons choose the outcome. */
export function PayModal({ order, open, onClose, onDone }: { order: Order; open: boolean; onClose: () => void; onDone: (order: Order) => void }) {
  const [busy, setBusy] = useState<GatewayOutcome | null>(null);
  const [error, setError] = useState("");
  const pay = async (o: (typeof OPTIONS)[number]) => {
    setBusy(o.outcome);
    setError("");
    try {
      onDone(await payOrder(order.id, o.outcome, o.method));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title={`Pay ${formatPaise(order.totalPaise)}`} description={`Order ${order.orderNo}. Prototype of the payment window (Razorpay test mode).`}>
      {error && <p role="alert" className="mb-3 text-danger">{error}</p>}
      <ul className="grid gap-2">
        {OPTIONS.map((o) => (
          <li key={o.outcome}><Button fullWidth variant={o.outcome === "success" ? "primary" : "secondary"} loading={busy === o.outcome} disabled={busy !== null} onClick={() => void pay(o)}>{o.label}</Button><p className="mt-1 text-xs text-muted">{o.hint}</p></li>
        ))}
      </ul>
    </Modal>
  );
}

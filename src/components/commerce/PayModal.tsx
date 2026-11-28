"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { API_MODE } from "~/lib/api/mode";
import { formatPaise } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import { errorMessage } from "~/lib/services/base";
import { afterPayment, type CheckoutParams, confirmPayment, type GatewayOutcome, payOrder, startPayment } from "~/lib/services/orders";
import type { Order } from "~/lib/types";

const OPTIONS: { outcome: GatewayOutcome; method: NonNullable<Order["method"]>; label: string; hint: string }[] = [
  { outcome: "success", method: "upi", label: "Pay with UPI", hint: "Test UPI: payment succeeds" },
  { outcome: "failure", method: "card", label: "Pay with card", hint: "Test card: the bank declines" },
  { outcome: "pending", method: "netbanking", label: "Pay with net banking", hint: "Test bank: payment stays pending" },
];

interface RazorpayReply { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }
type RazorpayCtor = new (options: Record<string, unknown>) => { open(): void };

let scriptLoading: Promise<RazorpayCtor> | null = null;
/** Razorpay Checkout is loaded only when someone pays. */
function loadRazorpay(): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  scriptLoading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.async = true;
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error("The payment window did not load.")));
    s.onerror = () => { scriptLoading = null; reject(new Error("The payment window could not load. Check your connection and try again.")); };
    document.body.appendChild(s);
  });
  return scriptLoading;
}

/**
 * The payment window. In demo mode, and with the backend's mock gateway, three test buttons choose the outcome. With Razorpay
 * configured on the server, Razorpay Checkout opens instead; its reply is checked by the server before anything is given.
 */
export function PayModal({ order, open, onClose, onDone }: { order: Order; open: boolean; onClose: () => void; onDone: (order: Order) => void }) {
  const brand = useAppState((s) => s.settings.branding.name);
  const [busy, setBusy] = useState<GatewayOutcome | null>(null);
  const [error, setError] = useState("");
  const [gateway, setGateway] = useState<CheckoutParams | null>(null);
  // True only while Razorpay's own window is on screen; until then (or if its script fails) this window shows progress or the error.
  const [razorpayOpen, setRazorpayOpen] = useState(false);
  // The latest callbacks, so the window opens once per "open" even though the parent passes new functions on every render.
  const done = useRef({ onClose, onDone });
  useEffect(() => { done.current = { onClose, onDone }; });

  useEffect(() => {
    if (!open || !API_MODE) return;
    let live = true;
    startPayment(order.id).then(async (params) => {
      if (!live) return;
      setError("");
      setGateway(params);
      if (params.provider !== "razorpay") return;
      const Razorpay = await loadRazorpay();
      if (!live) return;
      new Razorpay({
        key: params.keyId, amount: params.amountPaise, currency: "INR", order_id: params.providerOrderId, name: brand, description: params.description,
        prefill: { name: params.name, email: params.email }, notes: { orderNo: params.orderNo }, theme: { color: "#2a5490" },
        handler: async (r: RazorpayReply) => {
          try {
            setRazorpayOpen(false);
            done.current.onDone(await afterPayment(await confirmPayment(order.id, { providerOrderId: r.razorpay_order_id, providerPaymentId: r.razorpay_payment_id, signature: r.razorpay_signature })));
          } catch {
            done.current.onClose(); // the status page shows what the server knows; the webhook or the sweep completes a real payment
          }
        },
        modal: { ondismiss: () => { setRazorpayOpen(false); done.current.onClose(); } },
      }).open();
      setRazorpayOpen(true);
    }).catch((e) => { if (live) setError(errorMessage(e)); });
    return () => { live = false; };
  }, [open, order.id, brand]);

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
  // With Razorpay the test buttons never show: only progress, or an error if its window could not open.
  const waiting = API_MODE && (!gateway || gateway.provider === "razorpay");
  return (
    <Modal open={open && !razorpayOpen} onClose={onClose} title={`Pay ${formatPaise(order.totalPaise)}`} description={`Order ${order.orderNo}. ${API_MODE ? "Test payment window (mock gateway on this server)." : "Prototype of the payment window (Razorpay test mode)."}`}>
      {error && <p role="alert" className="mb-3 text-danger">{error}</p>}
      {waiting && !error ? (
        <p role="status" className="text-muted">Opening the payment window…</p>
      ) : (
        <ul className="grid gap-2">
          {OPTIONS.map((o) => (
            <li key={o.outcome}><Button fullWidth variant={o.outcome === "success" ? "primary" : "secondary"} loading={busy === o.outcome} disabled={busy !== null || waiting} onClick={() => void pay(o)}>{o.label}</Button><p className="mt-1 text-xs text-muted">{o.hint}</p></li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

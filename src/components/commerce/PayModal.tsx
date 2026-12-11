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
interface RazorpayFailure { error?: { description?: string; reason?: string } }
interface RazorpayCheckout { open(): void; on(event: "payment.failed", cb: (r: RazorpayFailure) => void): void }
type RazorpayCtor = new (options: Record<string, unknown>) => RazorpayCheckout;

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
  // Razorpay keeps its window open after a failed attempt so the learner can retry there; the reason is kept for when it closes.
  const lastFailure = useRef<string | null>(null);
  const checkout = useRef<RazorpayCheckout | null>(null);
  const [canRetry, setCanRetry] = useState(false);
  // The latest callbacks, so the window opens once per "open" even though the parent passes new functions on every render.
  const done = useRef({ onClose, onDone });
  useEffect(() => { done.current = { onClose, onDone }; });

  useEffect(() => {
    if (!open || !API_MODE) return;
    let live = true;
    startPayment(order.id).then(async (params) => {
      if (!live) return;
      setError("");
      setCanRetry(false);
      setGateway(params);
      if (params.provider !== "razorpay") return;
      const Razorpay = await loadRazorpay();
      if (!live) return;
      lastFailure.current = null;
      const rzp = new Razorpay({
        key: params.keyId, amount: params.amountPaise, currency: "INR", order_id: params.providerOrderId, name: brand, description: params.description,
        prefill: { name: params.name, email: params.email }, notes: { orderNo: params.orderNo }, theme: { color: "#0f766e" },
        handler: async (r: RazorpayReply) => {
          setRazorpayOpen(false);
          try {
            done.current.onDone(await afterPayment(await confirmPayment(order.id, { providerOrderId: r.razorpay_order_id, providerPaymentId: r.razorpay_payment_id, signature: r.razorpay_signature })));
          } catch (e) {
            // Nothing is given without the server's check; the webhook or the sweep still completes a real payment.
            setCanRetry(false);
            setError(errorMessage(e));
          }
        },
        modal: {
          ondismiss: () => {
            setRazorpayOpen(false);
            if (!lastFailure.current) return done.current.onClose();
            setCanRetry(true);
            setError(`The payment did not go through: ${lastFailure.current} You can try again with the same or another method.`);
          },
        },
      });
      rzp.on("payment.failed", (r) => {
        const why = r.error?.description?.trim() || "the bank or app declined it.";
        lastFailure.current = /[.!?]$/.test(why) ? why : `${why}.`;
      });
      checkout.current = rzp;
      rzp.open();
      setRazorpayOpen(true);
    }).catch((e) => { if (live) setError(errorMessage(e)); });
    return () => { live = false; };
  }, [open, order.id, brand]);

  const retry = () => {
    if (!checkout.current) return;
    lastFailure.current = null;
    setError("");
    setCanRetry(false);
    setRazorpayOpen(true);
    checkout.current.open();
  };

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
  // With Razorpay the test buttons never show: only progress, Razorpay's own window, or what went wrong with a way on.
  const razorpay = gateway?.provider === "razorpay";
  const waiting = API_MODE && !gateway;
  const description = !API_MODE ? "Prototype of the payment window (Razorpay test mode)." : razorpay ? "Secure payment by Razorpay: UPI, cards and net banking." : gateway ? "Test payment window (mock gateway on this server)." : "";
  return (
    <Modal open={open && !razorpayOpen} onClose={onClose} title={`Pay ${formatPaise(order.totalPaise)}`} description={`Order ${order.orderNo}. ${description}`.trim()}>
      {error && <p role="alert" className="mb-3 text-danger">{error}</p>}
      {waiting || razorpay ? (
        !error ? <p role="status" className="text-muted">Opening the payment window…</p> : (
          <div className="grid gap-2">
            {canRetry && <Button fullWidth onClick={retry}>Try again</Button>}
            <Button fullWidth variant={canRetry ? "secondary" : "primary"} onClick={onClose}>{razorpay ? "See order status" : "Close"}</Button>
          </div>
        )
      ) : (
        <ul className="grid gap-2">
          {OPTIONS.map((o) => (
            <li key={o.outcome}><Button fullWidth variant={o.outcome === "success" ? "primary" : "secondary"} loading={busy === o.outcome} disabled={busy !== null} onClick={() => void pay(o)}>{o.label}</Button><p className="mt-1 text-xs text-muted">{o.hint}</p></li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

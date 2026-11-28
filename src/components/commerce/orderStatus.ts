import type { Tone } from "~/components/ui/Card";
import type { Order } from "~/lib/types";

export const ORDER_STATUS: Record<Order["status"], { label: string; tone: Tone }> = {
  paid: { label: "Paid", tone: "success" }, pending: { label: "Pending", tone: "warning" }, failed: { label: "Failed", tone: "danger" },
  expired: { label: "Expired", tone: "neutral" }, refunded: { label: "Refunded", tone: "neutral" }, partially_refunded: { label: "Partly refunded", tone: "neutral" },
};

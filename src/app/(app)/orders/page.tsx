"use client";

import Link from "next/link";
import { useMemo } from "react";

import { ORDER_STATUS } from "~/components/commerce/orderStatus";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/EmptyState";
import { type Column, Table } from "~/components/ui/Table";
import { formatDateTime, formatPaise } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import type { Order } from "~/lib/types";

export default function OrdersPage() {
  const { user } = useCurrentUser();
  const all = useAppState((s) => s.orders);
  const orders = useMemo(() => all.filter((o) => o.userId === user?.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [all, user]);
  const columns: Column<Order>[] = [
    { key: "no", header: "Order", render: (o) => <Link className="font-medium underline" href={`/orders/${o.orderNo}`}>{o.orderNo}</Link> },
    { key: "date", header: "Date", render: (o) => formatDateTime(o.createdAt, "date") },
    { key: "items", header: "Items", render: (o) => o.items.map((i) => i.title).join(", ") },
    { key: "total", header: "Total", align: "right", render: (o) => (o.totalPaise ? formatPaise(o.totalPaise) : "Free") },
    { key: "status", header: "Status", render: (o) => <Badge tone={ORDER_STATUS[o.status].tone}>{ORDER_STATUS[o.status].label}</Badge> },
    { key: "invoice", header: "Invoice", render: (o) => (o.invoiceNo ? <Link className="underline" href={`/orders/${o.orderNo}/invoice`}>View<span className="sr-only"> invoice for {o.orderNo}</span></Link> : <span className="text-muted">None</span>) },
  ];
  return (
    <>
      <PageTitle>Orders</PageTitle>
      <PageHeader title="Orders" description="Your purchases, invoices and refunds." />
      {orders.length === 0 ? <EmptyState title="No orders yet" description="When you buy a course, bundle or membership it appears here." action={<Button href="/courses">Browse courses</Button>} /> : <Table caption="Your orders" columns={columns} rows={orders} rowKey={(o) => o.id} />}
    </>
  );
}

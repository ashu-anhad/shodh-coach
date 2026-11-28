"use client";

import { useMemo, useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { type Col, DataTable } from "~/components/admin/DataTable";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { Select, Textarea } from "~/components/ui/fields";
import { formatDateTime, formatPaise } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import { adminDecideRefund } from "~/lib/services/admin";
import type { Refund } from "~/lib/types";

export default function AdminRefundsPage() {
  const refunds = useAppState((s) => s.refunds);
  const users = useAppState((s) => s.users);
  const run = useAction();
  const [status, setStatus] = useState("requested");
  const [deciding, setDeciding] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const rows = useMemo(() => refunds.filter((r) => !status || r.status === status), [refunds, status]);
  const target = refunds.find((r) => r.id === deciding);
  const name = (id: string) => users.find((u) => u.id === id)?.fullName ?? id;

  const columns: Col<Refund>[] = [
    { key: "o", header: "Order", render: (r) => r.orderNo, value: (r) => r.orderNo },
    { key: "l", header: "Learner", render: (r) => name(r.userId), value: (r) => name(r.userId) },
    { key: "a", header: "Amount", align: "right", render: (r) => formatPaise(r.amountPaise), value: (r) => r.amountPaise / 100 },
    { key: "r", header: "Reason", render: (r) => r.reason },
    { key: "d", header: "Requested", render: (r) => formatDateTime(r.createdAt, "date"), value: (r) => r.createdAt.slice(0, 10) },
    { key: "s", header: "Status", render: (r) => <span><Badge tone={r.status === "approved" ? "success" : r.status === "rejected" ? "danger" : "warning"}>{r.status}</Badge>{r.creditNoteNo && <span className="block text-xs text-muted">{r.creditNoteNo}</span>}</span>, value: (r) => r.status },
    { key: "x", header: "", render: (r) => r.status === "requested" ? <Button size="sm" onClick={() => { setDeciding(r.id); setNote(""); setError(""); }}>Decide<span className="sr-only"> on {r.orderNo}</span></Button> : null },
  ];

  return (
    <AdminPage title="Refunds" description="Approve or reject requests. Approving revokes access and issues a credit note." permission={["order.manage"]}>
      <DataTable rows={rows} columns={columns} rowKey={(r) => r.id} caption="Refunds" csvName="refunds" searchText={(r) => `${r.orderNo} ${name(r.userId)} ${r.reason}`}
        filters={<Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All" options={[{ value: "requested", label: "Waiting" }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" }]} />} empty="No refund requests here." />
      <Modal open={!!target} onClose={() => setDeciding(null)} title={target ? `Refund for ${target.orderNo}` : ""} description={target ? `${name(target.userId)} · ${formatPaise(target.amountPaise)}` : ""}>
        {target && (
          <div className="grid gap-3">
            <p className="text-sm">“{target.reason}”</p>
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            <Textarea label="Note to the learner (needed to reject)" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="flex gap-2">
              <Button onClick={async () => { if (await run(() => adminDecideRefund(target.id, true, note || undefined), "Refund approved", setError)) setDeciding(null); }}>Approve refund</Button>
              <Button variant="secondary" onClick={async () => { if (await run(() => adminDecideRefund(target.id, false, note), "Refund rejected", setError)) setDeciding(null); }}>Reject</Button>
            </div>
          </div>
        )}
      </Modal>
    </AdminPage>
  );
}

"use client";

import { useMemo, useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { type Col, DataTable } from "~/components/admin/DataTable";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { Select, Textarea } from "~/components/ui/fields";
import { API_MODE } from "~/lib/api/mode";
import { formatDateTime, formatPaise } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import { adminDecideRefund } from "~/lib/services/admin";
import type { Refund } from "~/lib/types";
import { DialogActions, FormSection } from "~/components/ui/FormParts";

type Row = Refund & { learnerName?: string };

export default function AdminRefundsPage() {
  const refunds = useAppState((s) => s.refunds);
  const users = useAppState((s) => s.users);
  const run = useAction();
  const [status, setStatus] = useState("requested");
  const [deciding, setDeciding] = useState<Row | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const rows = useMemo(() => (API_MODE ? [] : refunds.filter((r) => !status || r.status === status)), [refunds, status]);
  const target = deciding;
  const name = (r: Row) => r.learnerName ?? users.find((u) => u.id === r.userId)?.fullName ?? r.userId;

  const columns: Col<Row>[] = [
    { key: "order", header: "Order", render: (r) => r.orderNo, value: (r) => r.orderNo },
    { key: "learner", header: "Learner", render: name, value: name },
    { key: "amount", header: "Amount", align: "right", render: (r) => formatPaise(r.amountPaise), value: (r) => r.amountPaise / 100 },
    { key: "r", header: "Reason", render: (r) => r.reason },
    { key: "requested", header: "Requested", render: (r) => formatDateTime(r.createdAt, "date"), value: (r) => r.createdAt.slice(0, 10) },
    { key: "status", header: "Status", render: (r) => <span><Badge tone={r.status === "approved" ? "success" : r.status === "rejected" ? "danger" : "warning"}>{r.status}</Badge>{r.creditNoteNo && <span className="block text-xs text-muted">{r.creditNoteNo}</span>}</span>, value: (r) => r.status },
    { key: "x", header: "", render: (r) => r.status === "requested" ? <Button size="sm" onClick={() => { setDeciding(r); setNote(""); setError(""); }}>Decide<span className="sr-only"> on {r.orderNo}</span></Button> : null },
  ];

  return (
    <AdminPage title="Refunds" description="Approve or reject requests. Approving revokes access and issues a credit note." permission={["order.manage"]}>
      <DataTable rows={rows} columns={columns} rowKey={(r) => r.id} caption="Refunds" csvName="refunds" searchText={(r) => `${r.orderNo} ${name(r)} ${r.reason}`} server={API_MODE ? { kind: "refunds", filters: { status } } : undefined}
        filters={<Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All" options={[{ value: "requested", label: "Waiting" }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" }]} />} empty="No refund requests here." />
      <Modal size="lg" open={!!target} onClose={() => setDeciding(null)} title={target ? `Refund for ${target.orderNo}` : ""} description={target ? `${name(target)} · ${formatPaise(target.amountPaise)}` : ""}>
        {target && (
          <div className="grid gap-4">
            <FormSection icon="chat" tone="marigold" title="The learner's reason"><p className="rounded-xl border border-neutral-200 bg-white p-4 text-sm">“{target.reason}”</p></FormSection>
            {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
            <FormSection icon="mail" tone="teal" title="Your reply"><Textarea label="Note to the learner (needed to reject)" rows={4} value={note} onChange={(e) => setNote(e.target.value)} /></FormSection>
            <DialogActions>
              <Button variant="secondary" onClick={async () => { if (await run(() => adminDecideRefund(target.id, false, note), "Refund rejected", setError)) setDeciding(null); }}>Reject</Button>
              <Button onClick={async () => { if (await run(() => adminDecideRefund(target.id, true, note || undefined), "Refund approved", setError)) setDeciding(null); }}>Approve refund</Button>
            </DialogActions>
          </div>
        )}
      </Modal>
    </AdminPage>
  );
}

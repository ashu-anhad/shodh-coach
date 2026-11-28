"use client";

import { useMemo, useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { type Col, DataTable } from "~/components/admin/DataTable";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { Select, Textarea } from "~/components/ui/fields";
import { formatDateTime } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import { updateLead } from "~/lib/services/admin";
import type { Lead } from "~/lib/types";

export default function AdminLeadsPage() {
  const leads = useAppState((s) => s.leads);
  const run = useAction();
  const [type, setType] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const rows = useMemo(() => leads.filter((l) => !type || l.type === type), [leads, type]);
  const l = leads.find((x) => x.id === open);
  const columns: Col<Lead>[] = [
    { key: "d", header: "Date", render: (x) => formatDateTime(x.createdAt, "date"), value: (x) => x.createdAt.slice(0, 10) },
    { key: "t", header: "Type", render: (x) => x.type, value: (x) => x.type },
    { key: "n", header: "Name", render: (x) => x.name ?? "", value: (x) => x.name ?? "" },
    { key: "e", header: "Email", render: (x) => x.email, value: (x) => x.email },
    { key: "i", header: "Institution", render: (x) => x.institution ?? "", value: (x) => x.institution ?? "" },
    { key: "m", header: "Message", render: (x) => x.message ?? "", value: (x) => x.message ?? "" },
    { key: "s", header: "Status", render: (x) => <Badge tone={(x.status ?? "new") === "new" ? "warning" : x.status === "contacted" ? "accent" : "neutral"}>{x.status ?? "new"}</Badge>, value: (x) => x.status ?? "new" },
    { key: "x", header: "", render: (x) => <Button size="sm" variant="secondary" onClick={() => { setOpen(x.id); setNote(x.note ?? ""); }}>Update<span className="sr-only"> {x.email}</span></Button> },
  ];
  return (
    <AdminPage title="Leads" description="Newsletter sign-ups, contact messages, institutional enquiries and webinar registrations." permission={["lead.view"]}>
      <DataTable rows={rows} columns={columns} rowKey={(x) => x.id} caption="Leads" csvName="leads" searchText={(x) => `${x.name ?? ""} ${x.email} ${x.institution ?? ""} ${x.message ?? ""}`}
        filters={<Select label="Type" value={type} onChange={(e) => setType(e.target.value)} placeholder="All" options={["newsletter", "contact", "institutional", "webinar"].map((v) => ({ value: v, label: v }))} />} />
      <Modal open={!!l} onClose={() => setOpen(null)} title={l ? `Lead: ${l.email}` : ""}>
        {l && <div className="grid gap-3"><p className="text-sm">{l.message ?? "No message."}</p>
          <Select label="Status" value={l.status ?? "new"} onChange={(e) => run(() => updateLead(l.id, { status: e.target.value as Lead["status"], note: l.note }), "Status saved")} options={["new", "contacted", "closed"].map((v) => ({ value: v, label: v }))} />
          <Textarea label="Note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /><Button className="self-start" onClick={async () => { if (await run(() => updateLead(l.id, { status: l.status ?? "new", note }), "Note saved")) setOpen(null); }}>Save note</Button></div>}
      </Modal>
    </AdminPage>
  );
}

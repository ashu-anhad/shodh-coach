"use client";

import { useMemo, useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { type Col, DataTable } from "~/components/admin/DataTable";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { Select, Textarea } from "~/components/ui/fields";
import { API_MODE } from "~/lib/api/mode";
import { formatDateTime } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import { updateLead } from "~/lib/services/admin";
import type { Lead } from "~/lib/types";

export default function AdminLeadsPage() {
  const leads = useAppState((s) => s.leads);
  const run = useAction();
  const [type, setType] = useState("");
  const [open, setOpen] = useState<Lead | null>(null);
  const [note, setNote] = useState("");
  const rows = useMemo(() => (API_MODE ? [] : leads.filter((l) => !type || l.type === type)), [leads, type]);
  const l = open && !API_MODE ? leads.find((x) => x.id === open.id) : open;
  const columns: Col<Lead>[] = [
    { key: "date", header: "Date", render: (x) => formatDateTime(x.createdAt, "date"), value: (x) => x.createdAt.slice(0, 10) },
    { key: "type", header: "Type", render: (x) => x.type, value: (x) => x.type },
    { key: "name", header: "Name", render: (x) => x.name ?? "", value: (x) => x.name ?? "" },
    { key: "email", header: "Email", render: (x) => x.email, value: (x) => x.email },
    { key: "institution", header: "Institution", render: (x) => x.institution ?? "", value: (x) => x.institution ?? "" },
    { key: "m", header: "Message", render: (x) => x.message ?? "" },
    { key: "status", header: "Status", render: (x) => <Badge tone={(x.status ?? "new") === "new" ? "warning" : x.status === "contacted" ? "accent" : "neutral"}>{x.status ?? "new"}</Badge>, value: (x) => x.status ?? "new" },
    { key: "x", header: "", render: (x) => <Button size="sm" variant="secondary" onClick={() => { setOpen(x); setNote(x.note ?? ""); }}>Update<span className="sr-only"> {x.email}</span></Button> },
  ];
  return (
    <AdminPage title="Leads" description="Newsletter sign-ups, contact messages, institutional enquiries and webinar registrations." permission={["lead.view"]}>
      <DataTable rows={rows} columns={columns} rowKey={(x) => x.id} caption="Leads" csvName="leads" searchText={(x) => `${x.name ?? ""} ${x.email} ${x.institution ?? ""} ${x.message ?? ""}`} server={API_MODE ? { kind: "leads", filters: { type } } : undefined}
        filters={<Select label="Type" value={type} onChange={(e) => setType(e.target.value)} placeholder="All" options={["newsletter", "contact", "institutional", "webinar"].map((v) => ({ value: v, label: v }))} />} />
      <Modal size="lg" open={!!l} onClose={() => setOpen(null)} title={l ? `Lead: ${l.email}` : ""}>
        {l && <div className="grid gap-3"><p className="text-sm">{l.message ?? "No message."}</p>
          <Select label="Status" value={l.status ?? "new"} onChange={async (e) => { const status = e.target.value as Lead["status"]; if (await run(() => updateLead(l.id, { status, note: l.note }), "Status saved") && API_MODE) setOpen({ ...l, status }); }} options={["new", "contacted", "closed"].map((v) => ({ value: v, label: v }))} />
          <Textarea label="Note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /><Button className="self-start" onClick={async () => { if (await run(() => updateLead(l.id, { status: l.status ?? "new", note }), "Note saved")) setOpen(null); }}>Save note</Button></div>}
      </Modal>
    </AdminPage>
  );
}

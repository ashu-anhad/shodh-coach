"use client";

import { useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { type Col, DataTable } from "~/components/admin/DataTable";
import { CERT_TYPE } from "~/components/commerce/certificateTypes";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { Input, Textarea } from "~/components/ui/fields";
import { Tabs } from "~/components/ui/Tabs";
import { useAdminExtras } from "~/lib/api/client";
import { API_MODE } from "~/lib/api/mode";
import { formatDateTime } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import { decideNameChange, reinstateCertificate, revokeCertificate, saveSettings } from "~/lib/services/admin";
import type { Certificate } from "~/lib/types";
import { DialogActions, FormSection } from "~/components/ui/FormParts";

function Criteria() {
  const c = useAppState((s) => s.settings.certificate);
  const run = useAction();
  const [v, setV] = useState({ signatory: c.signatory, title: c.signatoryTitle, pct: String(c.minCompletionPct) });
  const [error, setError] = useState("");
  return (
    <form noValidate className="grid max-w-3xl gap-4" onSubmit={async (e) => { e.preventDefault(); setError(""); await run(() => saveSettings({ certificate: { signatory: v.signatory, signatoryTitle: v.title, minCompletionPct: Number(v.pct) } }), "Certificate settings saved", setError); }}>
      {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
      <FormSection icon="award" tone="teal" title="When a certificate is issued">
      <Input label="Share of lessons to complete for a certificate (%)" inputMode="numeric" hint="100 means every lesson, including quizzes and assignments." value={v.pct} onChange={(e) => setV({ ...v, pct: e.target.value })} />
      </FormSection>
      <FormSection icon="edit" tone="marigold" title="Signature">
      <div className="grid gap-4 sm:grid-cols-2"><Input label="Signatory name" value={v.signatory} onChange={(e) => setV({ ...v, signatory: e.target.value })} /><Input label="Signatory title" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></div>
      <div role="note" className="rounded-xl border-4 border-double border-accent-700 bg-white p-4 text-center text-sm"><p className="font-display text-lg">Certificate of completion</p><p className="mt-1 text-muted">Preview of the signature block</p><p className="mt-2 font-semibold">{v.signatory}</p><p className="text-muted">{v.title}</p></div>
      </FormSection>
      <div className="flex justify-end"><Button type="submit">Save</Button></div>
    </form>
  );
}

export default function AdminCertificatesPage() {
  const app = useAppState((s) => s);
  const run = useAction();
  const [revoke, setRevoke] = useState<Certificate | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const extras = useAdminExtras();
  const name = (id: string) => app.users.find((u) => u.id === id)?.fullName ?? id;
  // Pending name corrections: from the admin data in API mode (the browser does not hold every certificate).
  const pending = API_MODE
    ? extras.nameCorrections.map((x) => ({ id: x.id, certificateNo: x.certificateNo, learner: x.learnerName, from: x.recipientName, to: x.requestedName }))
    : app.certificates.filter((c) => c.nameCorrection?.status === "pending").map((c) => ({ id: c.id, certificateNo: c.certificateNo, learner: name(c.userId), from: c.recipientName, to: c.nameCorrection!.requestedName }));
  const columns: Col<Certificate>[] = [
    { key: "number", header: "Number", render: (c) => <span className="font-mono">{c.certificateNo}</span>, value: (c) => c.certificateNo },
    { key: "recipient", header: "Recipient", render: (c) => c.recipientName, value: (c) => c.recipientName },
    { key: "title", header: "For", render: (c) => c.title, value: (c) => c.title },
    { key: "type", header: "Type", render: (c) => CERT_TYPE[c.type], value: (c) => c.type },
    { key: "issued", header: "Issued", render: (c) => formatDateTime(c.issuedAt, "date"), value: (c) => c.issuedAt.slice(0, 10) },
    { key: "status", header: "Status", render: (c) => <Badge tone={c.status === "valid" ? "success" : "danger"}>{c.status}</Badge>, value: (c) => c.status },
    { key: "x", header: "", render: (c) => c.status === "valid" ? <Button size="sm" variant="ghost" onClick={() => { setRevoke(c); setReason(""); setError(""); }}>Revoke<span className="sr-only"> {c.certificateNo}</span></Button> : <Button size="sm" variant="secondary" onClick={() => run(() => reinstateCertificate(c.id), "Certificate reinstated")}>Reinstate<span className="sr-only"> {c.certificateNo}</span></Button> },
  ];
  return (
    <AdminPage title="Certificates" description="Issued certificates, name corrections, and the criteria and signature." permission={["course.manage"]}>
      <Tabs label="Certificates" tabs={[
        { id: "issued", label: "Issued", content: <DataTable rows={API_MODE ? [] : app.certificates} columns={columns} rowKey={(c) => c.id} caption="Certificates" csvName="certificates" searchText={(c) => `${c.certificateNo} ${c.recipientName} ${c.title}`} server={API_MODE ? { kind: "certificates" } : undefined} /> },
        { id: "names", label: `Name corrections (${pending.length})`, content: pending.length === 0 ? <p className="text-muted">No requests waiting.</p> : (
          <ul className="grid gap-2">{pending.map((c) => <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-neutral-200 bg-white p-3 text-sm"><span>{c.learner}: “{c.from}” to “{c.to}” on {c.certificateNo}</span><span className="flex gap-2"><Button size="sm" onClick={() => run(() => decideNameChange(c.id, true), "Name updated")}>Approve</Button><Button size="sm" variant="secondary" onClick={() => run(() => decideNameChange(c.id, false), "Request rejected")}>Reject</Button></span></li>)}</ul>) },
        { id: "criteria", label: "Criteria and signature", content: <Criteria /> },
      ]} />
      <Modal open={!!revoke} onClose={() => setRevoke(null)} title={`Revoke ${revoke?.certificateNo ?? ""}`} description="The public check will show it as revoked.">
        {revoke && <div className="grid gap-4">{error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}<FormSection icon="shield" tone="rose" title="Why"><Textarea label="Reason" hint="Kept in the audit log." rows={4} value={reason} onChange={(e) => setReason(e.target.value)} /></FormSection><DialogActions><Button variant="ghost" onClick={() => setRevoke(null)}>Cancel</Button><Button variant="danger" onClick={async () => { if (await run(() => revokeCertificate(revoke.id, reason), "Certificate revoked", setError)) setRevoke(null); }}>Revoke certificate</Button></DialogActions></div>}
      </Modal>
    </AdminPage>
  );
}

"use client";

import { useMemo, useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { type Col, DataTable } from "~/components/admin/DataTable";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { Checkbox, Input, Select, Textarea } from "~/components/ui/fields";
import { Tabs } from "~/components/ui/Tabs";
import { API_MODE } from "~/lib/api/mode";
import { formatDateTime } from "~/lib/format";
import { TEMPLATE_SPECS, isTemplateKey, type TemplateKey } from "~/lib/templates";
import { useAppState } from "~/lib/hooks";
import { saveTemplate, sendTestNotification } from "~/lib/services/admin";
import type { Channel, NotificationTemplate } from "~/lib/types";
import { DialogActions, FormSection } from "~/components/ui/FormParts";

const CHANNELS: Channel[] = ["email", "whatsapp", "sms", "in_app"];

function TemplateForm({ t, onDone }: { t: NotificationTemplate; onDone: () => void }) {
  const run = useAction();
  const [v, setV] = useState(t);
  const [error, setError] = useState("");
  return (
    <form noValidate className="grid gap-4" onSubmit={async (e) => { e.preventDefault(); if (await run(() => saveTemplate(v), "Template saved", setError)) onDone(); }}>
      {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
      <FormSection icon="mail" tone="teal" title="Message">
      <Input label="Subject" value={v.subject} onChange={(e) => setV({ ...v, subject: e.target.value })} />
      <Textarea label="Message" rows={5} hint={`Filled in when it is sent: ${["site", "name", ...(isTemplateKey(t.key) ? TEMPLATE_SPECS[t.key as TemplateKey].vars : [])].map((x) => `{{${x}}}`).join(", ")}.`} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} />
      </FormSection>
      <FormSection icon="bell" tone="marigold" title="How it is sent">
      <fieldset><legend className="mb-1 font-medium">Channels</legend><div className="flex flex-wrap gap-3">{CHANNELS.map((c) => <Checkbox key={c} label={c.replace("_", " ")} checked={v.channels.includes(c)} onChange={(e) => setV({ ...v, channels: e.target.checked ? [...v.channels, c] : v.channels.filter((x) => x !== c) })} />)}</div></fieldset>
      <Checkbox label="Template is on" checked={v.enabled} onChange={(e) => setV({ ...v, enabled: e.target.checked })} />
      {(!v.enabled || !v.channels.includes("email")) && <p role="note" className="rounded-md bg-warning-50 p-2 text-sm text-warning-800">While this template is off, or without the email channel, this email is not sent at all.</p>}
      </FormSection>
      <DialogActions><Button type="button" variant="secondary" onClick={() => run(() => sendTestNotification(t.id), "Test sent to your mailbox")}>Send me a test</Button><Button type="submit">Save template</Button></DialogActions>
    </form>
  );
}

export default function AdminNotificationsPage() {
  const app = useAppState((s) => s);
  const [edit, setEdit] = useState<NotificationTemplate | null>(null);
  const log = useMemo(() => API_MODE ? [] : [
    ...app.mailbox.map((m) => ({ id: m.id, at: m.createdAt, channel: m.to.startsWith("SMS") ? "sms" : "email", to: m.to, subject: m.subject, status: "delivered" })),
    ...app.notifications.map((n) => ({ id: n.id, at: n.createdAt, channel: "in app", to: app.users.find((u) => u.id === n.userId)?.email ?? n.userId, subject: n.title, status: n.read ? "read" : "delivered" })),
  ].sort((a, b) => b.at.localeCompare(a.at)), [app.mailbox, app.notifications, app.users]);
  const [channel, setChannel] = useState("");
  const cols: Col<(typeof log)[number]>[] = [
    { key: "at", header: "When", render: (r) => formatDateTime(r.at), value: (r) => r.at },
    { key: "channel", header: "Channel", render: (r) => r.channel.replace("_", " "), value: (r) => r.channel },
    { key: "to", header: "To", render: (r) => r.to, value: (r) => r.to },
    { key: "subject", header: "Subject", render: (r) => r.subject, value: (r) => r.subject },
    { key: "status", header: "Status", render: (r) => <Badge tone={r.status === "failed" ? "danger" : r.status === "skipped" ? "warning" : r.status === "read" ? "neutral" : "success"}>{r.status}</Badge>, value: (r) => r.status },
  ];
  return (
    <AdminPage title="Notifications" description="Message templates and the delivery log." permission={["content.manage"]}>
      <Tabs label="Notifications" tabs={[
        { id: "t", label: "Templates", content: (
          <ul className="grid gap-2 md:grid-cols-2">{app.templates.map((t) => <li key={t.id} className="rounded-lg border border-neutral-200 bg-white p-3"><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{t.name}</h3><Badge tone={t.enabled ? "success" : "neutral"}>{t.enabled ? "On" : "Off"}</Badge></div><p className="text-xs text-muted">{t.key} · {t.channels.join(", ")}</p><p className="mt-1 text-sm">{t.subject}</p><Button size="sm" variant="secondary" className="mt-2" onClick={() => setEdit(t)}>Edit<span className="sr-only"> {t.name}</span></Button></li>)}</ul>) },
        { id: "l", label: API_MODE ? "Delivery log" : `Delivery log (${log.length})`, content: <DataTable rows={log} columns={cols} rowKey={(r) => r.id} caption="Delivery log" csvName="delivery-log" searchText={(r) => `${r.to} ${r.subject}`} server={API_MODE ? { kind: "deliveries", filters: { channel } } : undefined}
          filters={API_MODE ? <Select label="Channel" value={channel} onChange={(e) => setChannel(e.target.value)} placeholder="All" options={[{ value: "email", label: "Email" }, { value: "in_app", label: "In the app" }]} /> : undefined} /> },
      ]} />
      <Modal size="lg" open={!!edit} onClose={() => setEdit(null)} title={`Edit: ${edit?.name ?? ""}`}>{edit && <TemplateForm key={edit.id} t={edit} onDone={() => setEdit(null)} />}</Modal>
    </AdminPage>
  );
}

"use client";

import { useMemo, useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { type Col, DataTable } from "~/components/admin/DataTable";
import { DOUBT_STATUS } from "~/components/support/status";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { Checkbox, Select, Textarea } from "~/components/ui/fields";
import { formatDateTime } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import { assignDoubt, adminReplyDoubt } from "~/lib/services/admin";
import { planTier } from "~/lib/services/doubts";
import { doubtDueAt } from "~/lib/support";
import { useNow } from "~/lib/useNow";
import type { Doubt } from "~/lib/types";

const WAITING = ["open", "in_progress", "reopened"];

export default function AdminDoubtsPage() {
  const app = useAppState((s) => s);
  const now = useNow(60_000);
  const run = useAction();
  const [overdue, setOverdue] = useState(false);
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const name = (id: string) => app.users.find((u) => u.id === id)?.fullName ?? id;
  const due = (d: Doubt) => doubtDueAt(d, planTier(app, d.userId, new Date(now ?? 0))).getTime();
  const late = (d: Doubt) => now !== null && WAITING.includes(d.status) && due(d) < now;
  const rows = useMemo(() => app.doubts.filter((d) => (!status || d.status === status) && (!overdue || late(d))), // eslint-disable-next-line react-hooks/exhaustive-deps
    [app.doubts, status, overdue, now]);
  const staff = app.users.filter((u) => u.roles.some((r) => ["instructor", "ta", "super_admin"].includes(r)));
  const d = app.doubts.find((x) => x.id === open);

  const columns: Col<Doubt>[] = [
    { key: "t", header: "Doubt", render: (x) => <button type="button" className="min-h-tap text-left font-medium underline" onClick={() => { setOpen(x.id); setError(""); }}>{x.title ?? x.text.slice(0, 50)}</button>, value: (x) => x.title ?? x.text },
    { key: "l", header: "Learner", render: (x) => name(x.userId), value: (x) => name(x.userId) },
    { key: "c", header: "Course", render: (x) => app.courses.find((c) => c.id === x.courseId)?.title ?? "General", value: (x) => x.courseId ?? "" },
    { key: "s", header: "Status", render: (x) => <span className="inline-flex flex-wrap gap-1"><Badge tone={DOUBT_STATUS[x.status].tone}>{DOUBT_STATUS[x.status].label}</Badge>{late(x) && <Badge tone="danger">Overdue</Badge>}{x.escalated && <Badge tone="warning">Escalated</Badge>}</span>, value: (x) => x.status },
    { key: "a", header: "Assigned", render: (x) => (x.assigneeId ? name(x.assigneeId) : "Nobody"), value: (x) => x.assigneeId ?? "" },
    { key: "d", header: "Due", render: (x) => (WAITING.includes(x.status) ? formatDateTime(new Date(due(x)).toISOString(), "datetime") : ""), value: (x) => due(x) },
  ];

  return (
    <AdminPage title="Doubt monitor" description="Every doubt across the platform, with answer deadlines." permission={["support.manage"]}>
      <DataTable rows={rows} columns={columns} rowKey={(x) => x.id} caption="Doubts" csvName="doubts" searchText={(x) => `${x.title ?? ""} ${x.text} ${name(x.userId)}`}
        filters={<><Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All" options={Object.entries(DOUBT_STATUS).map(([value, v]) => ({ value, label: v.label }))} /><Checkbox label="Overdue only" checked={overdue} onChange={(e) => setOverdue(e.target.checked)} /></>} />
      <Modal size="lg" open={!!d} onClose={() => setOpen(null)} title={d ? (d.title ?? "Doubt") : ""} description={d ? `${name(d.userId)} · ${DOUBT_STATUS[d.status].label}` : ""}>
        {d && (
          <div className="grid gap-3 text-sm">
            <p className="rounded-md bg-neutral-50 p-3 whitespace-pre-line">{d.text}</p>
            {d.replies.map((r) => <p key={r.id} className={`rounded-md p-3 ${r.role === "staff" ? "bg-accent-50" : "bg-neutral-50"}`}><span className="font-medium">{r.byName}:</span> {r.text}</p>)}
            {error && <p role="alert" className="text-danger">{error}</p>}
            <div className="flex flex-wrap items-end gap-2"><Select label="Assign to" value={d.assigneeId ?? ""} placeholder="Nobody" onChange={(e) => run(() => assignDoubt(d.id, e.target.value || undefined), "Assigned")} options={staff.map((u) => ({ value: u.id, label: u.fullName }))} /><Button variant="secondary" disabled={d.escalated} onClick={() => run(() => assignDoubt(d.id, d.assigneeId, true), "Escalated")}>{d.escalated ? "Escalated" : "Escalate"}</Button></div>
            <Textarea label="Answer the learner" rows={3} value={reply} onChange={(e) => setReply(e.target.value)} />
            <Button className="self-start" onClick={async () => { if (await run(() => adminReplyDoubt(d.id, reply), "Answer sent", setError)) setReply(""); }}>Send answer</Button>
          </div>
        )}
      </Modal>
    </AdminPage>
  );
}

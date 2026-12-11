"use client";

import { useEffect, useMemo, useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { TICKET_STATUS } from "~/components/support/status";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/EmptyState";
import { Input, Select, Textarea } from "~/components/ui/fields";
import { Pagination } from "~/components/ui/Pagination";
import { loadSupportDesk, useDeskPage } from "~/lib/api/client";
import { API_MODE } from "~/lib/api/mode";
import { formatDateTime } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import { addInternalNote, adminReplyTicket, updateTicket } from "~/lib/services/admin";
import { TICKET_CATEGORY } from "~/lib/services/tickets";

const CANNED = [
  { label: "We are looking into it", text: "Thanks for getting in touch. We are looking into this and will update you within one working day." },
  { label: "Payment received", text: "We can see your payment and have unlocked your access. Please log out and in again, and tell us if anything is still missing." },
  { label: "Refund policy", text: "Courses can be refunded within 7 days if less than 20% is complete. You can request it from Orders; we will review it within 3 working days." },
  { label: "Closing: resolved", text: "This is now resolved. Reply here if anything is still wrong and we will reopen it." },
];

export default function AdminSupportPage() {
  const app = useAppState((s) => s);
  const run = useAction();
  const [status, setStatus] = useState("open");
  const [openId, setOpenId] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [applied, setApplied] = useState("");
  const [page, setPage] = useState(1);
  const desk = useDeskPage();
  // API mode: the server sends one page for this status and search; the store holds those tickets.
  useEffect(() => {
    if (API_MODE) loadSupportDesk({ status, q: applied, page }).catch(() => {});
  }, [status, applied, page]);
  const tickets = useMemo(() => API_MODE
    ? desk.ids.map((id) => app.tickets.find((t) => t.id === id)).filter((t): t is NonNullable<typeof t> => !!t)
    : app.tickets.filter((t) => (!status || t.status === status) && (!applied || `${t.ticketNo} ${t.subject}`.toLowerCase().includes(applied.toLowerCase()))).sort((a, b) => (a.priority === "high" ? -1 : 0) - (b.priority === "high" ? -1 : 0) || a.updatedAt.localeCompare(b.updatedAt)), [app.tickets, status, applied, desk.ids]);
  const t = app.tickets.find((x) => x.id === openId);
  const staff = app.users.filter((u) => u.roles.some((r) => ["support", "super_admin"].includes(r)));
  const name = (id: string) => app.users.find((u) => u.id === id)?.fullName ?? id;

  return (
    <AdminPage title="Support tickets" description="Payments, access and technical problems." permission={["support.manage"]}>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="max-w-xs"><Select label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} placeholder="All" options={Object.entries(TICKET_STATUS).map(([value, v]) => ({ value, label: v.label }))} /></div>
        <form role="search" className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); setApplied(search.trim()); setPage(1); }}><Input label="Ticket, subject or learner" type="search" value={search} onChange={(e) => setSearch(e.target.value)} /><Button type="submit" variant="secondary">Search</Button></form>
        {API_MODE && <p role="status" className="text-sm text-muted">{desk.loading ? "Loading…" : `${desk.total} ${desk.total === 1 ? "ticket" : "tickets"}`}</p>}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-label="Tickets">{tickets.length === 0 ? <EmptyState title="No tickets here" /> : (
          <ul className="grid gap-2">{tickets.map((x) => (
            <li key={x.id}><button type="button" aria-pressed={openId === x.id} onClick={() => { setOpenId(x.id); setError(""); }} className={`w-full rounded-lg border p-3 text-left ${openId === x.id ? "border-accent bg-accent-50" : "border-neutral-200 bg-white"}`}>
              <span className="flex flex-wrap items-center gap-2"><span className="font-medium">{x.ticketNo} {x.subject}</span><Badge tone={TICKET_STATUS[x.status].tone}>{TICKET_STATUS[x.status].label}</Badge>{x.priority === "high" && <Badge tone="danger">High</Badge>}</span>
              <span className="block text-sm text-muted">{name(x.userId)} · {TICKET_CATEGORY[x.category]} · {x.assigneeId ? `assigned to ${name(x.assigneeId)}` : "unassigned"}</span></button></li>))}</ul>)}
          {API_MODE && <Pagination className="mt-3" page={page} pageSize={desk.size} total={desk.total} onPageChange={setPage} label="Ticket pages" />}</section>
        <section aria-label="Selected ticket" className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
          {!t ? <p className="text-muted">Choose a ticket.</p> : (
            <div className="grid gap-4">
              <h2 className="font-display text-xl font-bold">{t.ticketNo}: {t.subject}</h2>
              <div className="grid gap-3 rounded-xl bg-neutral-50 p-3 sm:grid-cols-3">
                <Select label="Assigned to" value={t.assigneeId ?? ""} placeholder="Unassigned" onChange={(e) => run(() => updateTicket(t.id, { assigneeId: e.target.value || undefined }), "Assignment saved")} options={staff.map((u) => ({ value: u.id, label: u.fullName }))} />
                <Select label="Priority" value={t.priority} onChange={(e) => run(() => updateTicket(t.id, { priority: e.target.value as "low" | "normal" | "high" }), "Priority saved")} options={["low", "normal", "high"].map((p) => ({ value: p, label: p }))} />
                <Select label="Status" value={t.status} onChange={(e) => run(() => updateTicket(t.id, { status: e.target.value as "open" }), "Status saved")} options={Object.entries(TICKET_STATUS).map(([value, v]) => ({ value, label: v.label }))} />
              </div>
              <div className="grid gap-2">{t.messages.map((m) => <div key={m.id} className={`rounded-xl p-3 text-sm ${m.role === "staff" ? "ml-6 bg-accent-50" : "mr-6 border border-neutral-200 bg-white"}`}><p className="font-medium">{m.byName} <span className="font-normal text-muted">· {formatDateTime(m.createdAt)}</span></p><p className="whitespace-pre-line">{m.text}</p></div>)}</div>
              {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
              <div className="grid gap-3 rounded-2xl border border-accent-100 bg-accent-50 p-4"><div><p className="mb-1.5 text-sm font-semibold">Canned replies</p><div className="flex flex-wrap gap-1">{CANNED.map((c) => <Button key={c.label} size="sm" variant="secondary" onClick={() => setReply(c.text)}>{c.label}</Button>)}</div></div>
              <Textarea label="Reply to the learner" rows={4} value={reply} onChange={(e) => setReply(e.target.value)} />
              <div className="flex flex-wrap gap-2"><Button onClick={async () => { if (await run(() => adminReplyTicket(t.id, reply, "pending"), "Reply sent", setError)) setReply(""); }}>Reply and wait for learner</Button><Button variant="secondary" onClick={async () => { if (await run(() => adminReplyTicket(t.id, reply, "resolved"), "Replied and resolved", setError)) setReply(""); }}>Reply and resolve</Button></div>
              </div>
              <div className="rounded-xl border border-dashed border-warning bg-warning-50 p-4"><h3 className="text-sm font-semibold text-warning-800">Internal notes (the learner cannot see these)</h3>
                <ul className="mt-1 grid gap-1 text-sm">{(t.internalNotes ?? []).map((n) => <li key={n.id}>{n.byName}: {n.text}</li>)}</ul>
                <Textarea label="Add a note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /><Button size="sm" variant="secondary" className="mt-2" onClick={async () => { if (await run(() => addInternalNote(t.id, note), "Note added", setError)) setNote(""); }}>Add note</Button></div>
            </div>)}
        </section>
      </div>
    </AdminPage>
  );
}

"use client";

import Link from "next/link";
import { useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { type Col, DataTable } from "~/components/admin/DataTable";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { Input, Select, Textarea } from "~/components/ui/fields";
import { Tabs } from "~/components/ui/Tabs";
import { useAdminExtras } from "~/lib/api/client";
import { API_MODE } from "~/lib/api/mode";
import { formatDateTime, formatPaise } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import { saveMentorProfile } from "~/lib/services/admin";
import { cancelSession } from "~/lib/services/studio";
import type { LiveSession, Mentor } from "~/lib/types";
import { DialogActions, FormSection } from "~/components/ui/FormParts";

function MentorForm({ mentor, onDone }: { mentor: Mentor; onDone: () => void }) {
  const run = useAction();
  const [v, setV] = useState({ headline: mentor.headline, bio: mentor.bio, expertise: mentor.expertise.join(", "), tools: mentor.tools.join(", "), p30: String(mentor.price30Paise / 100), p60: String(mentor.price60Paise / 100) });
  const [error, setError] = useState("");
  const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
  return (
    <form noValidate className="grid gap-4" onSubmit={async (e) => { e.preventDefault(); if (await run(() => saveMentorProfile(mentor.userId, { headline: v.headline, bio: v.bio, expertise: list(v.expertise), tools: list(v.tools), price30Paise: Math.round(Number(v.p30) * 100), price60Paise: Math.round(Number(v.p60) * 100) }), "Mentor saved", setError)) onDone(); }}>
      {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
      <FormSection icon="user" tone="teal" title="Profile">
      <Input label="Headline" value={v.headline} onChange={(e) => setV({ ...v, headline: e.target.value })} />
      <Textarea label="Bio" rows={3} value={v.bio} onChange={(e) => setV({ ...v, bio: e.target.value })} />
      </FormSection>
      <FormSection icon="award" tone="marigold" title="Expertise">
      <div className="grid gap-4 sm:grid-cols-2">
      <Input label="Expertise" hint="Separate with commas." value={v.expertise} onChange={(e) => setV({ ...v, expertise: e.target.value })} />
      <Input label="Tools" hint="Separate with commas." value={v.tools} onChange={(e) => setV({ ...v, tools: e.target.value })} />
      </div>
      </FormSection>
      <FormSection icon="tag" tone="rose" title="Prices" hint="Including GST">
      <div className="grid gap-3 sm:grid-cols-2"><Input label="30 minutes (₹)" inputMode="decimal" value={v.p30} onChange={(e) => setV({ ...v, p30: e.target.value })} /><Input label="60 minutes (₹)" inputMode="decimal" value={v.p60} onChange={(e) => setV({ ...v, p60: e.target.value })} /></div>
      </FormSection>
      <DialogActions><Button type="submit">Save mentor</Button></DialogActions>
    </form>
  );
}

export default function AdminSessionsPage() {
  const app = useAppState((s) => s);
  const run = useAction();
  const [edit, setEdit] = useState<Mentor | null>(null);
  const [add, setAdd] = useState("");
  const extras = useAdminExtras();
  const name = (id: string) => app.users.find((u) => u.id === id)?.fullName ?? id;
  // API mode: booking counts and people with the mentor role but no profile come from the server (the browser holds no bookings).
  const candidates = API_MODE ? extras.mentorCandidates.map((id) => ({ id, fullName: name(id) })) : app.users.filter((u) => u.roles.includes("mentor") && !app.mentors.some((m) => m.userId === u.id));
  const booked = (m: Mentor) => (API_MODE ? (extras.mentorBookings[m.userId]?.live ?? 0) : app.bookings.filter((b) => b.mentorId === m.userId && b.status !== "cancelled").length);

  const sCols: Col<LiveSession>[] = [
    { key: "t", header: "Session", render: (s) => <Link className="font-medium underline" href={`/studio/sessions/${s.id}`}>{s.title}</Link>, value: (s) => s.title },
    { key: "d", header: "When", render: (s) => formatDateTime(s.startsAt), value: (s) => s.startsAt },
    { key: "h", header: "Hosts", render: (s) => s.hostIds.map(name).join(", "), value: (s) => s.hostIds.map(name).join("; ") },
    { key: "r", header: "Registered", align: "right", render: (s) => `${s.registered}${s.capacity ? ` of ${s.capacity}` : ""}`, value: (s) => s.registered },
    { key: "a", header: "Access", render: (s) => (s.access === "paid" ? `Paid ${formatPaise(s.pricePaise ?? 0)}` : s.access), value: (s) => s.access },
    { key: "s", header: "Status", render: (s) => <Badge tone={s.status === "scheduled" ? "success" : s.status === "cancelled" ? "danger" : "neutral"}>{s.status}</Badge>, value: (s) => s.status },
    { key: "x", header: "", render: (s) => (s.status === "scheduled" ? <Button size="sm" variant="ghost" onClick={() => run(() => cancelSession(s.id), "Session cancelled")}>Cancel<span className="sr-only"> {s.title}</span></Button> : null) },
  ];
  const mCols: Col<Mentor>[] = [
    { key: "n", header: "Mentor", render: (m) => name(m.userId), value: (m) => name(m.userId) },
    { key: "h", header: "Headline", render: (m) => m.headline },
    { key: "p", header: "Prices", render: (m) => `${formatPaise(m.price30Paise)} / ${formatPaise(m.price60Paise)}`, value: (m) => m.price30Paise / 100 },
    { key: "r", header: "Rating", align: "right", render: (m) => (m.ratingCount ? `${m.rating.toFixed(1)} (${m.ratingCount})` : "None"), value: (m) => m.rating },
    { key: "b", header: "Bookings", align: "right", render: booked, value: booked },
    { key: "e", header: "", render: (m) => <Button size="sm" variant="secondary" onClick={() => setEdit(m)}>Edit<span className="sr-only"> {name(m.userId)}</span></Button> },
  ];

  return (
    <AdminPage title="Sessions and mentors" description="Every live session and mentor profile on the platform." permission={["session.manage"]}>
      <Tabs label="Sessions and mentors" tabs={[
        { id: "s", label: `Sessions (${app.sessions.length})`, content: <DataTable rows={[...app.sessions].sort((a, b) => b.startsAt.localeCompare(a.startsAt))} columns={sCols} rowKey={(s) => s.id} caption="Sessions" csvName="sessions" searchText={(s) => `${s.title} ${s.hostIds.map(name).join(" ")}`} /> },
        { id: "m", label: `Mentors (${app.mentors.length})`, content: (
          <div className="grid gap-4"><DataTable rows={app.mentors} columns={mCols} rowKey={(m) => m.userId} caption="Mentors" csvName="mentors" />
            {candidates.length > 0 && <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => { e.preventDefault(); if (await run(() => saveMentorProfile(add, {}), "Mentor profile created")) setAdd(""); }}><Select label="Add a mentor profile for" value={add} onChange={(e) => setAdd(e.target.value)} placeholder="Choose a user with the mentor role" options={candidates.map((u) => ({ value: u.id, label: u.fullName }))} /><Button type="submit" disabled={!add}>Create profile</Button></form>}</div>) },
      ]} />
      <Modal size="lg" open={!!edit} onClose={() => setEdit(null)} title={`Edit ${edit ? name(edit.userId) : ""}`}>{edit && <MentorForm key={edit.userId} mentor={edit} onDone={() => setEdit(null)} />}</Modal>
    </AdminPage>
  );
}

"use client";

import { useMemo, useState } from "react";

import { NeedPermission } from "~/components/studio/NeedPermission";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { AttachmentList } from "~/components/support/AttachmentList";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { Input, Select, Textarea } from "~/components/ui/fields";
import { formatDateTime } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { errorMessage } from "~/lib/services/base";
import { addSessionNotes } from "~/lib/services/mentoring";
import { markNoShow, saveAvailability } from "~/lib/services/studio";
import { WEEKDAYS } from "~/lib/slots";
import { toast } from "~/lib/toast";
import { useNow } from "~/lib/useNow";
import type { Mentor, MentoringBooking } from "~/lib/types";

type Window = Mentor["weekly"][number];

function Availability({ mentor }: { mentor: Mentor }) {
  const [weekly, setWeekly] = useState<Window[]>(mentor.weekly);
  const [buffer, setBuffer] = useState(String(mentor.bufferMin));
  const [max, setMax] = useState(String(mentor.maxPerDay));
  const [p30, setP30] = useState(String(mentor.price30Paise / 100));
  const [p60, setP60] = useState(String(mentor.price60Paise / 100));
  const [link, setLink] = useState(mentor.meetingUrl ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const patch = (i: number, w: Partial<Window>) => setWeekly(weekly.map((x, j) => (j === i ? { ...x, ...w } : x)));

  return (
    <form noValidate className="grid max-w-2xl gap-4" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      setError("");
      try { await saveAvailability({ weekly, bufferMin: Number(buffer), maxPerDay: Number(max), price30Paise: Math.round(Number(p30) * 100), price60Paise: Math.round(Number(p60) * 100), ...(mentor.meetingUrl !== undefined || link ? { meetingUrl: link } : {}) }); toast.success("Availability saved"); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
    }}>
      {error && <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
      <fieldset className="grid gap-2"><legend className="mb-1 font-medium">Weekly hours (IST)</legend>
        {weekly.length === 0 && <p className="text-sm text-muted">No hours set, so nobody can book you.</p>}
        {weekly.map((w, i) => (
          <div key={i} className="flex flex-wrap items-end gap-2">
            <Select label={`Day ${i + 1}`} value={String(w.weekday)} onChange={(e) => patch(i, { weekday: Number(e.target.value) })} options={WEEKDAYS.map((d, n) => ({ value: String(n), label: d }))} />
            <Input label="From" type="time" value={w.start} onChange={(e) => patch(i, { start: e.target.value })} />
            <Input label="To" type="time" value={w.end} onChange={(e) => patch(i, { end: e.target.value })} />
            <Button type="button" size="sm" variant="ghost" onClick={() => setWeekly(weekly.filter((_, j) => j !== i))}>Remove<span className="sr-only"> window {i + 1}</span></Button>
          </div>
        ))}
        <Button type="button" size="sm" variant="secondary" className="self-start" onClick={() => setWeekly([...weekly, { weekday: 1, start: "18:00", end: "20:00" }])}>Add hours</Button>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Buffer between sessions (minutes)" inputMode="numeric" value={buffer} onChange={(e) => setBuffer(e.target.value)} />
        <Input label="Most sessions per day" inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} />
        <Input label="Price for 30 minutes (₹)" inputMode="decimal" value={p30} onChange={(e) => setP30(e.target.value)} />
        <Input label="Price for 60 minutes (₹)" inputMode="decimal" value={p60} onChange={(e) => setP60(e.target.value)} />
      </div>
      <Input label="Your meeting link" hint="Your Zoom or Google Meet room (https). Booked learners see it on their Mentoring page." type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} />
      <Button type="submit" loading={busy} className="self-start">Save availability</Button>
    </form>
  );
}

function NotesForm({ b, onDone }: { b: MentoringBooking; onDone: () => void }) {
  const [notes, setNotes] = useState(b.notes ?? "");
  const [items, setItems] = useState(b.actionItems.map((i) => i.text).join("\n"));
  const [error, setError] = useState("");
  return (
    <form noValidate className="grid gap-3" onSubmit={async (e) => {
      e.preventDefault();
      if (notes.trim().length < 10) return setError("Write notes of at least 10 characters.");
      try { await addSessionNotes(b.id, notes, items.split("\n").map((x) => x.trim()).filter(Boolean)); toast.success("Notes saved. The learner can see them."); onDone(); } catch (err) { setError(errorMessage(err)); }
    }}>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Textarea label="Session notes" rows={5} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <Textarea label="Action items" hint="One per line. The learner can tick them off." rows={4} value={items} onChange={(e) => setItems(e.target.value)} />
      <Button type="submit" className="self-start">Save for the learner</Button>
    </form>
  );
}

export default function StudioMentoringPage() {
  const { user } = useCurrentUser();
  const app = useAppState((s) => s);
  const now = useNow(60_000);
  const [notesFor, setNotesFor] = useState<string | null>(null);
  const mentor = app.mentors.find((m) => m.userId === user?.id);
  const mine = useMemo(() => app.bookings.filter((b) => b.mentorId === user?.id && b.status !== "pending_payment").sort((a, b) => b.startsAt.localeCompare(a.startsAt)), [app.bookings, user]);
  const nameOf = (id: string) => app.users.find((u) => u.id === id)?.fullName ?? id;
  const editing = mine.find((b) => b.id === notesFor);

  return (
    <NeedPermission any={["mentoring.manage_own"]}>
      <PageTitle>Mentoring</PageTitle>
      <PageHeader title="Mentoring" description="Set when you can be booked, then keep notes for each session." />
      {!mentor ? <p role="status" className="rounded-md bg-warning-50 p-3">You are not set up as a mentor yet. Ask a content manager to add you.</p> : (
        <div className="grid gap-10">
          <section aria-labelledby="av"><h2 id="av" className="mb-3 text-xl font-semibold">Availability and prices</h2><Availability key={mentor.meetingUrl ?? "loading"} mentor={mentor} /></section>
          <section aria-labelledby="bk"><h2 id="bk" className="mb-3 text-xl font-semibold">Bookings</h2>
            {mine.length === 0 ? <p className="text-muted">No bookings yet.</p> : (
              <ul className="grid gap-3">{mine.map((b) => {
                const over = now !== null && new Date(b.startsAt).getTime() + b.durationMin * 60e3 <= now;
                return (
                  <li key={b.id} className="rounded-lg border border-neutral-200 bg-white p-4">
                    <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{nameOf(b.userId)}</span><Badge tone={b.status === "booked" ? "success" : b.status === "completed" ? "neutral" : "danger"}>{b.status.replace("_", " ")}</Badge></div>
                    <p className="text-sm text-muted">{formatDateTime(b.startsAt, "datetime", user?.timeZone)} · {b.durationMin} min</p>
                    <p className="mt-1 text-sm">Agenda: {b.agenda}</p>
                    <AttachmentList names={b.attachments} urls={b.attachmentUrls} />
                    <div className="mt-2 flex flex-wrap gap-2">
                      {b.status === "booked" && !over && (b.meetingUrl ? <Button size="sm" href={b.meetingUrl}>Meeting link</Button> : <span className="text-sm text-danger">Add your meeting link under Availability</span>)}
                      {(b.status === "completed" || (b.status === "booked" && over)) && <Button size="sm" variant="secondary" onClick={() => setNotesFor(b.id)}>{b.notes ? "Edit notes" : "Add notes"}<span className="sr-only"> for {nameOf(b.userId)}</span></Button>}
                      {b.status === "booked" && over && <Button size="sm" variant="ghost" onClick={() => markNoShow(b.id)}>Mark as no-show</Button>}
                    </div>
                  </li>
                );
              })}</ul>
            )}</section>
        </div>
      )}
      <Modal open={!!editing} onClose={() => setNotesFor(null)} title="Session notes">{editing && <NotesForm key={editing.id} b={editing} onDone={() => setNotesFor(null)} />}</Modal>
    </NeedPermission>
  );
}

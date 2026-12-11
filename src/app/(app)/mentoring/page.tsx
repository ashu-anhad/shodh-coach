"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";

import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { AttachmentList } from "~/components/support/AttachmentList";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/EmptyState";
import { Modal } from "~/components/ui/Modal";
import { Textarea } from "~/components/ui/fields";
import { Tabs } from "~/components/ui/Tabs";
import { API_MODE } from "~/lib/api/mode";
import { formatDateTime, formatPaise } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { errorMessage } from "~/lib/services/base";
import { addSessionNotes, cancelBooking, CANCEL_FREE_HOURS, MAX_RESCHEDULES, rescheduleBooking, slotsFor, toggleActionItem } from "~/lib/services/mentoring";
import { toast } from "~/lib/toast";
import { useNow } from "~/lib/useNow";
import type { MentoringBooking } from "~/lib/types";

const JOIN_BEFORE_MIN = 15;

function BookingCard({ b, now }: { b: MentoringBooking; now: number | null }) {
  const app = useAppState((s) => s);
  const { user } = useCurrentUser();
  const mentor = app.mentors.find((m) => m.userId === b.mentorId);
  const name = app.users.find((u) => u.id === b.mentorId)?.fullName ?? "Mentor";
  const zone = user?.timeZone ?? "Asia/Kolkata";
  const [resched, setResched] = useState(false);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState("");
  const start = new Date(b.startsAt).getTime();
  const end = start + b.durationMin * 60e3;
  const upcoming = b.status === "booked" && now !== null && end > now;
  const canJoin = upcoming && now !== null && now >= start - JOIN_BEFORE_MIN * 60e3;
  const early = now !== null && start - now >= CANCEL_FREE_HOURS * 3600e3;
  const awaitingNotes = b.status === "booked" && now !== null && end <= now;
  const order = app.orders.find((o) => o.items.some((i) => i.type === "mentoring" && i.id === b.id));
  const slots = useMemo(() => (resched && mentor && now !== null ? slotsFor(app, mentor, new Date(now), b.durationMin, b.id).slice(0, 24) : []), [resched, mentor, app, now, b.durationMin, b.id]);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setError("");
    try { await fn(); toast.success(ok); } catch (e) { setError(errorMessage(e)); }
  };

  return (
    <li className="rounded-lg border border-neutral-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-display text-lg font-semibold">{name}</h3>
        <Badge tone={b.status === "booked" ? "success" : b.status === "completed" ? "neutral" : b.status === "pending_payment" ? "warning" : "danger"}>{awaitingNotes ? "Held" : { pending_payment: "Awaiting payment", booked: "Booked", completed: "Completed", cancelled: "Cancelled", no_show: "Missed" }[b.status]}</Badge>
      </div>
      <p className="mt-1">{formatDateTime(b.startsAt, "datetime", zone)} · {b.durationMin} min · {b.paidWith === "credit" ? "included in your plan" : formatPaise(b.pricePaise)}</p>
      <p className="mt-2 text-sm text-muted">Agenda: {b.agenda}</p>
      <AttachmentList names={b.attachments} urls={b.attachmentUrls} />
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}

      {b.status === "completed" && (
        <div className="mt-3 rounded-md bg-accent-50 p-3 text-sm">
          <p className="font-semibold">Notes from {name}</p><p className="mt-1">{b.notes}</p>
          {b.actionItems.length > 0 && (
            <fieldset className="mt-2"><legend className="font-semibold">Action items</legend>
              {b.actionItems.map((i) => <label key={i.id} className="flex min-h-tap items-center gap-2"><input type="checkbox" className="size-5" checked={i.done} onChange={() => toggleActionItem(b.id, i.id)} />{i.text}</label>)}
            </fieldset>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {canJoin && (b.meetingUrl ? <Button href={b.meetingUrl}>Join now</Button> : <p className="self-center text-sm">Your mentor has not added the meeting link yet. If it is still missing at the start, open a support ticket.</p>)}
        {upcoming && !canJoin && <p className="self-center text-sm text-muted">The meeting link opens {JOIN_BEFORE_MIN} minutes before the start.</p>}
        {b.status === "pending_payment" && order && <Button href={`/checkout/${order.orderNo}/status`}>Complete payment</Button>}
        {b.status === "booked" && upcoming && <Button variant="secondary" onClick={() => setResched(true)} disabled={!early || b.rescheduledCount >= MAX_RESCHEDULES}>Reschedule</Button>}
        {(b.status === "booked" || b.status === "pending_payment") && upcoming && (
          <Button variant="secondary" onClick={() => act(async () => { const r = await cancelBooking(b.id); if (!r.refunded && !early) toast.info("Cancelled. It was within 24 hours, so it is not refunded."); }, "Booking cancelled")}>Cancel{!early ? " (no refund)" : ""}</Button>
        )}
      </div>
      {upcoming && !early && <p className="mt-1 text-xs text-muted">Within {CANCEL_FREE_HOURS} hours: it can no longer be rescheduled, and a cancellation is not refunded.</p>}

      {awaitingNotes && !API_MODE && (
        <details className="mt-3 rounded-md border border-dashed border-neutral-300 p-3 text-sm">
          <summary className="cursor-pointer font-medium">Prototype: act as the mentor</summary>
          <Textarea label="Session notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          <Button size="sm" className="mt-2" onClick={() => act(() => addSessionNotes(b.id, notes || "We covered the agenda and agreed next steps.", ["Follow up on the first step we agreed", "Send a short progress update"]), "Notes added")}>Add notes and action items</Button>
        </details>
      )}

      <Modal size="lg" open={resched} onClose={() => setResched(false)} title="Choose a new time" description={`Free until ${CANCEL_FREE_HOURS} hours before. You can reschedule ${MAX_RESCHEDULES} times.`}>
        {slots.length === 0 ? <p>No other times are open in the next 14 days.</p> : (
          <ul className="grid max-h-96 gap-2 overflow-y-auto sm:grid-cols-2">
            {slots.filter((s) => s.start !== b.startsAt).map((s) => <li key={s.start}><Button fullWidth variant="secondary" onClick={async () => { await act(() => rescheduleBooking(b.id, s.start), "Rescheduled"); setResched(false); }}>{formatDateTime(s.start, "datetime", zone)}</Button></li>)}
          </ul>
        )}
      </Modal>
    </li>
  );
}

function Mentoring() {
  const { user } = useCurrentUser();
  const all = useAppState((s) => s.bookings);
  const now = useNow(60_000);
  const params = useSearchParams();
  const mine = useMemo(() => all.filter((b) => b.userId === user?.id).sort((a, b) => b.startsAt.localeCompare(a.startsAt)), [all, user]);
  const isPast = (b: MentoringBooking) => b.status === "completed" || b.status === "no_show" || (b.status === "booked" && now !== null && new Date(b.startsAt).getTime() + b.durationMin * 60e3 <= now);
  const upcoming = mine.filter((b) => (b.status === "booked" || b.status === "pending_payment") && !isPast(b)).reverse();
  const past = mine.filter(isPast);
  const cancelled = mine.filter((b) => b.status === "cancelled");
  const list = (items: MentoringBooking[], empty: string) => items.length === 0 ? <EmptyState title={empty} action={<Button href="/mentors">Find a mentor</Button>} /> : <ul className="grid gap-3">{items.map((b) => <BookingCard key={b.id} b={b} now={now} />)}</ul>;

  return (
    <>
      <PageTitle>Mentoring</PageTitle>
      <PageHeader title="Mentoring" description="1:1 sessions with an expert on your topic, method or tool." actions={<Button href="/mentors">Book a session</Button>} />
      {params.get("booked") && <p role="status" className="mb-4 rounded-md bg-success-50 p-3 text-success-800">Your session is booked. We will send reminders 24 hours and 1 hour before.</p>}
      <p className="mb-4 text-sm text-muted">Your mentor guides and reviews your work. They never write it for you. See <Link className="underline" href="/legal/academic-integrity">Academic integrity</Link>.</p>
      <Tabs label="Bookings" tabs={[
        { id: "up", label: `Upcoming (${upcoming.length})`, content: list(upcoming, "No upcoming sessions") },
        { id: "past", label: `Past (${past.length})`, content: list(past, "No past sessions yet") },
        { id: "can", label: `Cancelled (${cancelled.length})`, content: list(cancelled, "Nothing cancelled") },
      ]} />
    </>
  );
}

export default function MentoringPage() {
  return <Suspense fallback={null}><Mentoring /></Suspense>;
}

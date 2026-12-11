"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { Icon } from "~/components/layout/Icon";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { addDays, addMonths, dayKey, labelOfDay, labelOfMonth, monthCells, monthOf, startOfWeek } from "~/components/sessions/dates";
import { Badge } from "~/components/ui/Card";
import { STREAM_WINDOW_MIN } from "~/lib/support";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/EmptyState";
import { Modal } from "~/components/ui/Modal";
import { Textarea } from "~/components/ui/fields";
import { buildIcs, downloadText, googleCalendarUrl } from "~/lib/calendar";
import { cn } from "~/lib/cn";
import { formatDateTime } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { SESSION_TYPE_LABEL } from "~/lib/selectors";
import { errorMessage } from "~/lib/services/base";
import { submitSessionFeedback } from "~/lib/services/sessions";
import { toast } from "~/lib/toast";
import { useNow } from "~/lib/useNow";
import type { LiveSession, SessionRegistration } from "~/lib/types";
import { SectionHeading } from "~/components/ui/Section";
import { DialogActions, FormSection } from "~/components/ui/FormParts";

const JOIN_BEFORE_MIN = 15;
type View = "list" | "week" | "month";

function Stars({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <fieldset><legend className="mb-1 font-medium">Your rating</legend>
      <div className="flex gap-1">{[1, 2, 3, 4, 5].map((n) => (
        <label key={n} className="cursor-pointer"><input type="radio" name="fb" className="peer sr-only" checked={value === n} onChange={() => onChange(n)} />
          <span aria-hidden="true" className={cn("inline-flex size-11 items-center justify-center text-2xl peer-focus-visible:outline-2", n <= value ? "text-warning" : "text-neutral-400")}>★</span><span className="sr-only">{n} stars</span></label>
      ))}</div>
    </fieldset>
  );
}

function SessionItem({ s, reg, now, zone, userId }: { s: LiveSession; reg?: SessionRegistration; now: number | null; zone: string; userId: string }) {
  const feedback = useAppState((x) => x.sessionFeedback.find((f) => f.sessionId === s.id && f.userId === userId));
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(feedback?.rating ?? 0);
  const [comment, setComment] = useState(feedback?.comment ?? "");
  const [error, setError] = useState("");
  const start = new Date(s.startsAt).getTime();
  const end = start + s.durationMin * 60e3;
  const canJoin = !!reg && reg.status === "registered" && now !== null && now >= start - JOIN_BEFORE_MIN * 60e3 && now <= end && s.status !== "cancelled";
  const ended = s.status === "ended";
  const streamed = !!(s.hasStream || s.youtubeId);
  const canWatch = streamed && !!reg && reg.status === "registered" && now !== null && now >= start - STREAM_WINDOW_MIN * 60e3 && !ended && s.status !== "cancelled";
  const label = reg ? { registered: "Registered", waitlist: "Waitlist", attended: "Attended", absent: "Missed", cancelled: "Cancelled" }[reg.status] : "Not registered";

  return (
    <li className="rounded-lg border border-neutral-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-display text-lg font-semibold"><Link className="hover:underline" href={`/live/${s.slug}`}>{s.title}</Link></h3>
        <Badge tone={reg ? (reg.status === "waitlist" ? "warning" : "success") : "neutral"}>{label}</Badge><Badge>{SESSION_TYPE_LABEL[s.type]}</Badge>
        {s.status === "cancelled" && <Badge tone="danger">Cancelled</Badge>}
      </div>
      <p className="mt-1 inline-flex items-center gap-2 text-sm"><Icon name="calendar" className="size-4" />{formatDateTime(s.startsAt, "datetime", zone)} · {s.durationMin} min</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {canWatch && <Button size="sm" href={`/live/${s.slug}#stream`}>Watch live</Button>}
        {canJoin && (s.joinUrl ? <Button size="sm" href={s.joinUrl}>Join now</Button> : !streamed && <span className="text-sm">Meeting link not added yet</span>)}
        {reg && !ended && reg.status === "registered" && !canJoin && !canWatch && <span className="self-center text-sm text-muted">{streamed ? `The live stream opens ${STREAM_WINDOW_MIN} min before.` : `Join link opens ${JOIN_BEFORE_MIN} min before.`}</span>}
        {!ended && s.status !== "cancelled" && (
          <>
            <Button size="sm" variant="secondary" onClick={() => downloadText(`${s.slug}.ics`, buildIcs(s, `${window.location.origin}/live/${s.slug}`), "text/calendar")}>Add to calendar (.ics)</Button>
            <Button size="sm" variant="ghost" onClick={() => window.open(googleCalendarUrl(s, `${window.location.origin}/live/${s.slug}`), "_blank", "noopener")}>Google Calendar</Button>
          </>
        )}
        {ended && s.recordingAvailable && <Button size="sm" href={`/live/${s.slug}#recording`}>Watch recording</Button>}
        {ended && reg && reg.status !== "cancelled" && reg.status !== "waitlist" && <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>{feedback ? "Edit feedback" : "Give feedback"}</Button>}
        {!reg && !ended && s.status !== "cancelled" && <Button size="sm" href={`/live/${s.slug}`}>Register</Button>}
      </div>
      <Modal size="lg" open={open} onClose={() => setOpen(false)} title={`Feedback: ${s.title}`} description="Hosts read every comment.">
        <form noValidate className="grid gap-4" onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          try { await submitSessionFeedback({ sessionId: s.id, userId, rating, comment }); toast.success("Thanks for your feedback"); setOpen(false); } catch (err) { setError(errorMessage(err)); }
        }}>
          {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
          <FormSection icon="star" tone="marigold" title="Your rating"><Stars value={rating} onChange={setRating} /></FormSection>
          <FormSection icon="chat" tone="teal" title="Comments" hint="Optional"><Textarea label="Comments (optional)" hideLabel rows={4} value={comment} onChange={(e) => setComment(e.target.value)} /></FormSection>
          <DialogActions><Button type="submit">Send feedback</Button></DialogActions>
        </form>
      </Modal>
    </li>
  );
}

export default function SessionsPage() {
  const { user } = useCurrentUser();
  const sessions = useAppState((s) => s.sessions);
  const registrations = useAppState((s) => s.registrations);
  const now = useNow(60_000);
  const zone = user?.timeZone ?? "Asia/Kolkata";
  const [view, setView] = useState<View>("list");
  const [showAll, setShowAll] = useState(false);
  const [anchorState, setAnchor] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

  const today = now === null ? null : dayKey(now, zone);
  const anchor = anchorState ?? today;
  const mine = useMemo(() => new Map(registrations.filter((r) => r.userId === user?.id && r.status !== "cancelled").map((r) => [r.sessionId, r])), [registrations, user]);
  const items = useMemo(
    () => sessions.filter((s) => (mine.has(s.id) || (showAll && s.status === "scheduled")) && s.status !== "cancelled" || (mine.has(s.id) && s.status === "cancelled")).sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    [sessions, mine, showAll],
  );
  const byDay = useMemo(() => {
    const m = new Map<string, LiveSession[]>();
    for (const s of items) m.set(dayKey(s.startsAt, zone), [...(m.get(dayKey(s.startsAt, zone)) ?? []), s]);
    return m;
  }, [items, zone]);

  const render = (list: LiveSession[], empty: string) => list.length === 0 ? <p className="text-muted">{empty}</p> : <ul className="grid gap-3">{list.map((s) => <SessionItem key={s.id} s={s} reg={mine.get(s.id)} now={now} zone={zone} userId={user!.id} />)}</ul>;
  const upcoming = items.filter((s) => s.status !== "ended");
  const past = items.filter((s) => s.status === "ended").reverse();

  const tab = (v: View, label: string) => (
    <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={cn("min-h-tap rounded-md border px-4 text-sm font-medium", view === v ? "border-accent bg-accent text-accent-fg" : "border-neutral-300 bg-white")}>{label}</button>
  );

  const weekDays = anchor ? Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(anchor), i)) : [];
  const selected = picked ?? today;

  return (
    <>
      <PageTitle>My sessions</PageTitle>
      <PageHeader title="Live sessions" description={`Your calendar. Times are shown in ${zone === "Asia/Kolkata" ? "IST" : zone}; change it in Account.`} actions={<Button variant="secondary" href="/live">Find sessions</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Calendar view" className="flex gap-2">{tab("list", "List")}{tab("week", "Week")}{tab("month", "Month")}</div>
        <label className="ml-auto flex min-h-tap items-center gap-2 text-sm"><input type="checkbox" className="size-5" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />Also show sessions I can register for</label>
      </div>

      {view === "list" && (
        items.length === 0 ? <EmptyState title="You are not registered for any sessions" description="Register for a webinar or workshop to see it here." action={<Button href="/live">Browse live sessions</Button>} /> : (
          <div className="grid gap-8">
            <section aria-labelledby="up"><SectionHeading id="up" icon="calendar" tone="teal" title="Upcoming" className="mb-4" />{render(upcoming, "Nothing upcoming.")}</section>
            <section aria-labelledby="pa"><SectionHeading id="pa" icon="info" tone="marigold" title="Past" className="mb-4" />{render(past, "No past sessions yet.")}</section>
          </div>
        )
      )}

      {view === "week" && anchor && (
        <section aria-label="Week view">
          <div className="mb-3 flex items-center justify-between gap-2">
            <Button size="sm" variant="secondary" onClick={() => setAnchor(addDays(anchor, -7))}>Previous week</Button>
            <h2 className="font-semibold">{labelOfDay(weekDays[0])} to {labelOfDay(weekDays[6])}</h2>
            <Button size="sm" variant="secondary" onClick={() => setAnchor(addDays(anchor, 7))}>Next week</Button>
          </div>
          <ol className="grid gap-3">
            {weekDays.map((d) => (
              <li key={d} className={cn("rounded-lg border bg-white p-3", d === today ? "border-accent" : "border-neutral-200")}>
                <h3 className="font-medium">{labelOfDay(d)}{d === today && <span className="text-sm text-accent-800"> · today</span>}</h3>
                {render(byDay.get(d) ?? [], "No sessions.")}
              </li>
            ))}
          </ol>
        </section>
      )}

      {view === "month" && anchor && (
        <section aria-label="Month view">
          <div className="mb-3 flex items-center justify-between gap-2">
            <Button size="sm" variant="secondary" onClick={() => setAnchor(addMonths(anchor, -1))}>Previous month</Button>
            <h2 className="font-semibold" aria-live="polite">{labelOfMonth(anchor)}</h2>
            <Button size="sm" variant="secondary" onClick={() => setAnchor(addMonths(anchor, 1))}>Next month</Button>
          </div>
          <div role="group" aria-label={`Days of ${labelOfMonth(anchor)}`} className="grid grid-cols-7 gap-1 text-center text-sm">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d} aria-hidden="true" className="py-1 font-medium text-muted">{d}</div>)}
            {monthCells(anchor).map((d, i) => d === null ? <div key={`b${i}`} aria-hidden="true" /> : (
              <button key={d} type="button" aria-pressed={selected === d} aria-label={`${labelOfDay(d)}, ${byDay.get(d)?.length ?? 0} sessions`} onClick={() => setPicked(d)}
                className={cn("flex min-h-tap flex-col items-center justify-center rounded-md border py-1", selected === d ? "border-accent bg-accent-50" : "border-neutral-200 bg-white", d === today && "font-bold")}>
                {Number(d.slice(8))}{(byDay.get(d)?.length ?? 0) > 0 && <span className="mt-0.5 size-1.5 rounded-full bg-accent" aria-hidden="true" />}
              </button>
            ))}
          </div>
          {selected && monthOf(selected) === monthOf(anchor) && <div className="mt-4"><h3 className="mb-2 font-medium">{labelOfDay(selected)}</h3>{render(byDay.get(selected) ?? [], "No sessions on this day.")}</div>}
        </section>
      )}
    </>
  );
}

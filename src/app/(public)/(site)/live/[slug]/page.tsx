"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { Icon } from "~/components/layout/Icon";
import { NotFoundPage } from "~/components/layout/ErrorPages";
import { VideoPlayer } from "~/components/learning/VideoPlayer";
import { PageTitle } from "~/components/layout/PageTitle";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Input } from "~/components/ui/fields";
import { API_MODE } from "~/lib/api/mode";
import { addToCart } from "~/lib/cart";
import { buildIcs, downloadText, googleCalendarUrl } from "~/lib/calendar";
import { formatDateTime, formatPaise } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { SESSION_TYPE_LABEL } from "~/lib/selectors";
import { cancelRegistration, eligibility, myRegistration, registerForSession } from "~/lib/services/sessions";
import { errorMessage } from "~/lib/services/base";
import { JOIN_WINDOW_MIN, STREAM_WINDOW_MIN } from "~/lib/support";
import { toast } from "~/lib/toast";
import { SectionHeading } from "~/components/ui/Section";

export default function LiveDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const { user } = useCurrentUser();
  const app = useAppState((s) => s);
  const session = app.sessions.find((s) => s.slug === slug);
  const [busy, setBusy] = useState(false);
  const [guest, setGuest] = useState({ name: "", email: "" });
  const [error, setError] = useState("");
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 30_000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, []);

  if (!session) return <NotFoundPage />;

  const hosts = session.hostIds.map((id) => app.users.find((u) => u.id === id)).filter((u) => !!u);
  const course = session.courseId ? app.courses.find((c) => c.id === session.courseId) : undefined;
  const reg = myRegistration(app, session.id, user);
  const check = eligibility(app, session, user);
  const full = !!session.capacity && session.registered >= session.capacity;
  const start = new Date(session.startsAt).getTime();
  const end = start + session.durationMin * 60e3;
  const canJoin = now !== null && !!reg && reg.status === "registered" && now >= start - JOIN_WINDOW_MIN * 60e3 && now <= end;
  // YouTube Live: seat holders watch here from 30 minutes before the start until the host ends the session.
  const streamed = !!(session.hasStream || session.youtubeId);
  const canWatch = streamed && now !== null && !!reg && reg.status === "registered" && now >= start - STREAM_WINDOW_MIN * 60e3 && (session.status === "scheduled" || session.status === "live");

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      toast.success(ok);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const register = () => run(() => registerForSession({ sessionId: session.id, user, ...guest }), full ? "Added to the waitlist" : "You are registered");

  let action: React.ReactNode;
  if (session.status === "cancelled") action = <p className="font-medium text-danger">This session was cancelled.</p>;
  else if (session.status === "ended") {
    action = session.recordingAvailable
      ? <Button fullWidth href="#recording">Watch the recording</Button>
      : <p className="text-muted">This session has ended. No recording is available.</p>;
  } else if (reg) {
    action = (
      <div className="grid gap-2">
        <p className="font-medium text-success">{reg.status === "waitlist" ? "You are on the waitlist" : "You are registered"}</p>
        {canWatch && <Button fullWidth href="#stream">Watch the live stream</Button>}
        {canJoin ? (session.joinUrl ? <Button fullWidth href={session.joinUrl}>Join now</Button> : streamed ? null : <p className="text-sm">The host has not added the meeting link yet. Reload this page in a minute.</p>) : reg.status === "registered" && !canWatch && <p className="text-sm text-muted">{streamed ? `The live stream opens here ${STREAM_WINDOW_MIN} minutes before the start.` : `The join link appears here ${JOIN_WINDOW_MIN} minutes before the start.`}</p>}
        {session.access === "paid" && reg.status === "registered"
          ? <p className="text-sm text-muted">To cancel a paid ticket, request a refund from <Link className="underline" href="/orders">your order</Link> (until {app.settings.refund.sessionHours} hours before the start).</p>
          : <Button variant="secondary" fullWidth disabled={busy} onClick={() => run(() => cancelRegistration(reg.id), "Registration cancelled")}>Cancel registration</Button>}
      </div>
    );
  } else if (!check.ok && check.reason === "login") {
    action = <Button fullWidth href={`/login?next=/live/${session.slug}`}>Log in to register</Button>;
  } else if (!check.ok && check.reason === "course") {
    action = <div className="grid gap-2"><p className="text-sm">This session is for learners of {course?.title ?? "a course"}.</p>{course && <Button fullWidth href={`/courses/${course.slug}`}>View the course</Button>}</div>;
  } else if (!check.ok && check.reason === "paid") {
    action = <Button fullWidth onClick={() => addToCart({ type: "session", id: session.id })}>Buy ticket · {formatPaise(session.pricePaise ?? 0)}</Button>;
  } else if (user) {
    action = <Button fullWidth disabled={busy} onClick={register}>{full ? "Join the waitlist" : "Register for free"}</Button>;
  } else {
    action = (
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void register(); }}>
        <Input label="Your name" value={guest.name} onChange={(e) => setGuest({ ...guest, name: e.target.value })} autoComplete="name" />
        <Input label="Email" type="email" value={guest.email} onChange={(e) => setGuest({ ...guest, email: e.target.value })} autoComplete="email" />
        <Button type="submit" fullWidth disabled={busy}>{full ? "Join the waitlist" : "Register for free"}</Button>
      </form>
    );
  }

  return (
    <>
      <PageTitle>{session.title}</PageTitle>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted"><Link href="/live" className="underline">Live sessions</Link></nav>
      <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
        <div className="min-w-0">
          <div className="flex flex-wrap gap-2"><Badge tone="accent">{SESSION_TYPE_LABEL[session.type]}</Badge>{session.status === "live" && <Badge tone="danger">Live now</Badge>}</div>
          <h1 className="mt-2 text-3xl font-semibold sm:text-4xl">{session.title}</h1>
          <p className="mt-2 inline-flex items-center gap-2"><Icon name="calendar" className="size-5" /> {formatDateTime(session.startsAt)} IST · {session.durationMin} min</p>
          <p className="mt-4 whitespace-pre-line">{session.description}</p>
          {hosts.length > 0 && <section aria-labelledby="hosts" className="mt-6"><SectionHeading id="hosts" icon="users" tone="teal" title="Hosted by" /><ul className="mt-2 grid gap-1">{hosts.map((h) => <li key={h.id}><Link className="underline" href={`/instructors/${h.id}`}>{h.fullName}</Link></li>)}</ul></section>}
          {session.materials.length > 0 && <section aria-labelledby="materials" className="mt-6"><SectionHeading id="materials" icon="file" tone="marigold" title="Materials" /><ul className="mt-2 list-disc pl-5">{session.materials.map((m) => <li key={m.label}>{m.label} <span className="text-sm text-muted">({m.when === "before" ? "before the session" : "after the session"})</span></li>)}</ul></section>}
          {canWatch && (
            <section id="stream" aria-labelledby="stream-title" className="mt-6 scroll-mt-20"><SectionHeading id="stream-title" icon="video" tone="rose" title="Live stream" />
              <p className="text-sm text-muted">Press Play. Before the host goes live, YouTube shows a waiting screen.</p>
              <VideoPlayer className="mt-2" demoId={session.youtubeId} source={{ kind: "stream", id: session.id }} title={`${session.title} (live)`} durationSec={session.durationMin * 60} hue={200} /></section>
          )}
          {session.status === "ended" && session.recordingAvailable && (
            <section id="recording" aria-labelledby="rec" className="mt-6"><SectionHeading id="rec" icon="video" tone="teal" title="Recording" />
              {(API_MODE || session.youtubeId) && user ? <VideoPlayer className="mt-2" demoId={session.youtubeId} source={{ kind: "session", id: session.id }} title={`${session.title} (recording)`} durationSec={session.durationMin * 60} /> : <p className="mt-2 text-muted">{user ? "The recording plays in the course player once available." : "Log in to watch the recording."}</p>}
              {!user && <Button className="mt-2" href={`/login?next=/live/${session.slug}`}>Log in</Button>}</section>
          )}
        </div>
        <aside className="lg:sticky lg:top-20 lg:self-start" aria-label="Registration">
          <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
            {session.capacity && <p className="mb-3 text-sm text-muted">{full ? "Full. You can join the waitlist." : `${session.capacity - session.registered} of ${session.capacity} seats left`}</p>}
            {session.access === "paid" && <p className="mb-3 text-xl font-semibold">{formatPaise(session.pricePaise ?? 0)}</p>}
            <div aria-live="polite">{action}</div>
            {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
            {session.status === "scheduled" && (
              <div className="mt-4 grid gap-2 border-t border-neutral-200 pt-4">
                <Button variant="secondary" fullWidth onClick={() => downloadText(`${session.slug}.ics`, buildIcs(session, window.location.href), "text/calendar")}>Add to calendar (.ics)</Button>
                <Button variant="ghost" fullWidth onClick={() => window.open(googleCalendarUrl(session, window.location.href), "_blank", "noopener")}>Add to Google Calendar</Button>
              </div>
            )}
          </div>
        </aside>
      </div>
    </>
  );
}

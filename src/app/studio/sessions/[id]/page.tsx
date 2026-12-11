"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";

import { ForbiddenPage, NotFoundPage } from "~/components/layout/ErrorPages";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { SessionForm } from "~/components/studio/SessionForm";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { downloadText } from "~/lib/calendar";
import { formatDateTime } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { can } from "~/lib/permissions";
import { errorMessage } from "~/lib/services/base";
import { cancelSession, endSession, markAttendance } from "~/lib/services/studio";
import { toCsv } from "~/lib/studio";
import { toast } from "~/lib/toast";
import { SectionHeading } from "~/components/ui/Section";

export default function StudioSessionPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useCurrentUser();
  const session = useAppState((s) => s.sessions.find((x) => x.id === id));
  const regs = useAppState((s) => s.registrations);
  const [edit, setEdit] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const list = useMemo(() => regs.filter((r) => r.sessionId === id && r.status !== "cancelled").sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [regs, id]);
  if (!session) return <NotFoundPage />;
  if (!user || !(can(user, "session.manage") || (can(user, "session.manage_own") && session.hostIds.includes(user.id)))) return <ForbiddenPage />;

  const over = session.status === "ended" || session.status === "cancelled";
  const run = async (fn: () => Promise<void>, ok: string) => { setError(""); try { await fn(); toast.success(ok); } catch (e) { setError(errorMessage(e)); } };
  const attended = list.filter((r) => r.status === "attended").length;

  return (
    <>
      <PageTitle>{session.title}</PageTitle>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted"><Link href="/studio/sessions" className="underline">Live sessions</Link></nav>
      <PageHeader title={session.title} description={<><Badge tone={session.status === "scheduled" ? "success" : session.status === "cancelled" ? "danger" : "neutral"}>{session.status}</Badge> <span className="ml-2">{formatDateTime(session.startsAt, "datetime", user.timeZone)} · {session.durationMin} min</span></>}
        actions={!over ? <><Button variant="secondary" onClick={() => setEdit(true)}>Edit</Button><Button variant="secondary" onClick={() => setConfirm(true)}>Cancel session</Button></> : undefined} />
      {error && <p role="alert" className="mb-3 rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}

      <section aria-labelledby="regs">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><SectionHeading id="regs" icon="video" tone="teal" title={<>Registrations ({list.length}{session.capacity ? ` of ${session.capacity}` : ""})</>} />
          <Button size="sm" variant="secondary" onClick={() => downloadText(`${session.slug}-registrations.csv`, toCsv([["name", "email", "status", "registered at"], ...list.map((r) => [r.name, r.email, r.status, r.createdAt])]), "text/csv")}>Export CSV</Button></div>
        {list.length === 0 ? <p className="text-muted">Nobody has registered yet.</p> : (
          <div className="relative overflow-x-auto"><table className="w-full text-left text-sm"><caption className="sr-only">Registrations</caption>
            <thead><tr className="border-b border-neutral-300"><th scope="col" className="py-2 pr-2">Name</th><th scope="col" className="px-2">Email</th><th scope="col" className="px-2">Status</th><th scope="col" className="px-2">Attendance</th></tr></thead>
            <tbody>{list.map((r) => (
              <tr key={r.id} className="border-b border-neutral-100"><td className="py-2 pr-2">{r.name}{!r.userId && <span className="text-muted"> (guest)</span>}</td><td className="px-2">{r.email}</td><td className="px-2">{r.status === "waitlist" ? <Badge tone="warning">Waitlist</Badge> : r.status}</td>
                <td className="px-2">{r.status !== "waitlist" && <span className="inline-flex gap-1"><Button size="sm" variant={r.status === "attended" ? "primary" : "secondary"} aria-pressed={r.status === "attended"} onClick={() => markAttendance(r.id, r.status === "attended" ? "registered" : "attended")}>Present<span className="sr-only"> {r.name}</span></Button><Button size="sm" variant={r.status === "absent" ? "primary" : "secondary"} aria-pressed={r.status === "absent"} onClick={() => markAttendance(r.id, r.status === "absent" ? "registered" : "absent")}>Absent<span className="sr-only"> {r.name}</span></Button></span>}</td></tr>
            ))}</tbody></table></div>
        )}
        {list.length > 0 && <p className="mt-2 text-sm text-muted">{attended} marked present.</p>}
      </section>

      {session.status !== "cancelled" && (
        <section aria-labelledby="end" className="mt-8 max-w-xl rounded-lg border border-neutral-200 bg-white p-4">
          <h2 id="end" className="font-semibold">{session.status === "ended" ? "Recording" : "After the session"}</h2>
          <p className="mt-1 text-sm">
            {session.status === "ended"
              ? (session.recordingAvailable ? "The YouTube Live video is the recording. Registered people (and the course's learners for a course session) can watch it." : "This session was not streamed on YouTube, so it has no recording.")
              : (session.youtubeId || session.hasStream ? "Streamed on YouTube Live: when you end the session, the same video becomes the recording." : "Add a YouTube Live link (Edit) to stream it; the stream then becomes the recording.")}
          </p>
          {session.status !== "ended" && <Button className="mt-3" onClick={() => run(() => endSession(session.id, !!(session.youtubeId || session.hasStream)), "Session marked as ended")}>Mark session as ended</Button>}
        </section>
      )}

      <Modal size="lg" open={edit} onClose={() => setEdit(false)} title="Edit session"><SessionForm session={session} onDone={() => setEdit(false)} /></Modal>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Cancel this session?" description="Registered people are told, and paid tickets are refunded."
        footer={<><Button variant="ghost" onClick={() => setConfirm(false)}>Keep it</Button><Button variant="danger" onClick={async () => { await run(() => cancelSession(session.id), "Session cancelled"); setConfirm(false); }}>Yes, cancel it</Button></>}><p>{list.length} {list.length === 1 ? "person is" : "people are"} registered.</p></Modal>
    </>
  );
}

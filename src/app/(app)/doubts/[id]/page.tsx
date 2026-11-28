"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { NotFoundPage } from "~/components/layout/ErrorPages";
import { PageTitle } from "~/components/layout/PageTitle";
import { AttachmentList } from "~/components/support/AttachmentList";
import { DOUBT_STATUS } from "~/components/support/status";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Textarea } from "~/components/ui/fields";
import { API_MODE } from "~/lib/api/mode";
import { formatDateTime } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { errorMessage } from "~/lib/services/base";
import { rateDoubt, replyToDoubt, resolveDoubt, staffReplyDoubt } from "~/lib/services/doubts";
import { toast } from "~/lib/toast";

export default function DoubtThreadPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useCurrentUser();
  const doubt = useAppState((s) => s.doubts.find((d) => d.id === id && d.userId === user?.id));
  const course = useAppState((s) => s.courses.find((c) => c.id === doubt?.courseId));
  const [reply, setReply] = useState("");
  const [staff, setStaff] = useState("");
  const [error, setError] = useState("");
  if (!doubt) return <NotFoundPage />;
  const zone = user?.timeZone ?? "Asia/Kolkata";
  const answered = doubt.replies.some((r) => r.role === "staff");
  const lesson = course?.sections.flatMap((s) => s.lessons).find((l) => l.id === doubt.lessonId);

  return (
    <>
      <PageTitle>{doubt.title ?? "Doubt"}</PageTitle>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted"><Link href="/doubts" className="underline">Doubts</Link></nav>
      <div className="flex flex-wrap items-center gap-2"><h1 className="text-2xl font-semibold">{doubt.title ?? doubt.text.slice(0, 70)}</h1><Badge tone={DOUBT_STATUS[doubt.status].tone}>{DOUBT_STATUS[doubt.status].label}</Badge></div>
      <p className="mt-1 text-sm text-muted">{course ? <>In <Link className="underline" href={`/courses/${course.slug}`}>{course.title}</Link>{lesson && <>, lesson “{lesson.title}”</>}</> : "General question"} · asked {formatDateTime(doubt.createdAt, "datetime", zone)}</p>

      <section aria-label="Conversation" className="mt-4 grid max-w-3xl gap-3">
        <div className="rounded-lg border border-neutral-200 bg-white p-4"><p className="font-medium">You</p><p className="mt-1 whitespace-pre-line">{doubt.text}</p><AttachmentList className="mt-2 text-sm text-muted" names={doubt.attachments} urls={doubt.attachmentUrls} /></div>
        {doubt.replies.map((r) => (
          <div key={r.id} className={`rounded-lg border p-4 ${r.role === "staff" ? "border-accent-200 bg-accent-50" : "border-neutral-200 bg-white"}`}>
            <p className="font-medium">{r.role === "staff" ? `${r.byName} (instructor)` : "You"} <span className="text-sm font-normal text-muted">· {formatDateTime(r.createdAt, "datetime", zone)}</span></p>
            <p className="mt-1 whitespace-pre-line">{r.text}</p>
          </div>
        ))}
      </section>

      {answered && doubt.status !== "resolved" && (
        <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Was the answer helpful?">
          <span className="font-medium">Was the answer helpful?</span>
          <Button size="sm" variant="secondary" onClick={() => rateDoubt(doubt.id, "helpful").catch((e) => setError(errorMessage(e)))}>Yes, resolve</Button>
          <Button size="sm" variant="secondary" onClick={() => rateDoubt(doubt.id, "not_helpful").catch((e) => setError(errorMessage(e)))}>Not yet</Button>
        </div>
      )}
      {doubt.rating && <p className="mt-3 text-sm text-muted" role="status">You rated the answer {doubt.rating === "helpful" ? "helpful" : "not helpful"}.</p>}

      <form noValidate className="mt-6 grid max-w-3xl gap-2" onSubmit={async (e) => {
        e.preventDefault();
        setError("");
        try { await replyToDoubt(doubt.id, reply); setReply(""); } catch (err) { setError(errorMessage(err)); }
      }}>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Textarea label={doubt.status === "resolved" ? "Reply (this reopens the doubt)" : "Reply"} rows={3} value={reply} onChange={(e) => setReply(e.target.value)} />
        <div className="flex gap-2"><Button type="submit" variant="secondary">Send reply</Button>{doubt.status !== "resolved" && <Button type="button" variant="ghost" onClick={async () => { try { await resolveDoubt(doubt.id); toast.success("Marked as resolved"); } catch (err) { setError(errorMessage(err)); } }}>Mark as resolved</Button>}</div>
      </form>

      {!API_MODE && <details className="mt-8 max-w-3xl rounded-md border border-dashed border-neutral-300 p-3 text-sm">
        <summary className="cursor-pointer font-medium">Prototype: reply as the instructor</summary>
        <p className="mt-1 text-muted">The real inbox is in the studio (round 6).</p>
        <Textarea label="Instructor reply" rows={3} value={staff} onChange={(e) => setStaff(e.target.value)} />
        <Button size="sm" className="mt-2" onClick={async () => { await staffReplyDoubt(doubt.id, "u-ananya", staff || "Thanks for asking. Start from your research question and check it against the lesson's method; reply here if it is still unclear."); setStaff(""); }}>Send as Dr. Ananya Rao</Button>
      </details>}
    </>
  );
}

"use client";

import { useMemo, useState } from "react";

import { NeedPermission } from "~/components/studio/NeedPermission";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { DOUBT_STATUS } from "~/components/support/status";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/EmptyState";
import { Checkbox, Select, Textarea } from "~/components/ui/fields";
import { formatDateTime } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { can } from "~/lib/permissions";
import { planTier, staffReplyDoubt, staffTakeDoubt } from "~/lib/services/doubts";
import { doubtDueAt } from "~/lib/support";
import { AttachmentList } from "~/components/support/AttachmentList";
import { errorMessage } from "~/lib/services/base";
import { scopedCourses } from "~/lib/studio";
import { toast } from "~/lib/toast";
import { useNow } from "~/lib/useNow";
import type { Doubt } from "~/lib/types";

const WAITING = ["open", "in_progress", "reopened"];

export default function DoubtInboxPage() {
  const { user } = useCurrentUser();
  const app = useAppState((s) => s);
  const now = useNow(60_000);
  const [status, setStatus] = useState("");
  const [courseId, setCourseId] = useState("");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");

  const courses = useMemo(() => scopedCourses(app, user), [app, user]);
  const ids = useMemo(() => new Set(courses.map((c) => c.id)), [courses]);
  const dueOf = (d: Doubt) => doubtDueAt(d, planTier(app, d.userId, new Date(now ?? 0)));
  const isOverdue = (d: Doubt) => now !== null && WAITING.includes(d.status) && dueOf(d).getTime() < now;

  const list = useMemo(
    () => app.doubts
      .filter((d) => (!d.courseId || ids.has(d.courseId)) && (!status || d.status === status) && (!courseId || d.courseId === courseId) && (!overdueOnly || isOverdue(d)))
      .sort((a, b) => Number(isOverdue(b)) - Number(isOverdue(a)) || a.createdAt.localeCompare(b.createdAt)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [app.doubts, ids, status, courseId, overdueOnly, now],
  );
  const open = list.find((d) => d.id === openId);
  const nameOf = (id: string) => app.users.find((u) => u.id === id)?.fullName ?? id;
  const waitingCount = app.doubts.filter((d) => (!d.courseId || ids.has(d.courseId)) && WAITING.includes(d.status)).length;

  return (
    <NeedPermission any={["doubt.answer"]}>
      <PageTitle>Doubt inbox</PageTitle>
      <PageHeader title="Doubt inbox" description={`${waitingCount} waiting for an answer. Oldest and overdue come first.`} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All" options={Object.entries(DOUBT_STATUS).map(([value, v]) => ({ value, label: v.label }))} />
        <Select label="Course" value={courseId} onChange={(e) => setCourseId(e.target.value)} placeholder="All courses" options={courses.map((c) => ({ value: c.id, label: c.title }))} />
        <Checkbox label="Overdue only" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <section aria-label="Doubts">
          {list.length === 0 ? <EmptyState title="Nothing here" description="No doubts match these filters." /> : (
            <ul className="grid gap-2">{list.map((d) => (
              <li key={d.id}>
                <button type="button" aria-pressed={openId === d.id} onClick={() => { setOpenId(d.id); setError(""); }} className={`w-full rounded-lg border p-3 text-left ${openId === d.id ? "border-accent bg-accent-50" : "border-neutral-200 bg-white"}`}>
                  <span className="flex flex-wrap items-center gap-2"><span className="font-medium">{d.title ?? d.text.slice(0, 60)}</span><Badge tone={DOUBT_STATUS[d.status].tone}>{DOUBT_STATUS[d.status].label}</Badge>{isOverdue(d) && <Badge tone="danger">Overdue</Badge>}</span>
                  <span className="mt-1 block text-sm text-muted">{nameOf(d.userId)} · {app.courses.find((c) => c.id === d.courseId)?.title ?? "General"}{WAITING.includes(d.status) && <> · due {formatDateTime(dueOf(d).toISOString(), "datetime", user?.timeZone)}</>}</span>
                </button>
              </li>
            ))}</ul>
          )}
        </section>

        <section aria-label="Selected doubt" className="rounded-lg border border-neutral-200 bg-white p-4">
          {!open ? <p className="text-muted">Choose a doubt to read and answer it.</p> : (
            <>
              <h2 className="font-display text-lg font-semibold">{open.title ?? open.text.slice(0, 60)}</h2>
              <p className="text-sm text-muted">From {nameOf(open.userId)} · {planTier(app, open.userId, new Date(now ?? 0)) === "none" ? "no plan" : `${planTier(app, open.userId, new Date(now ?? 0))} plan`}</p>
              <div className="mt-3 grid gap-2">
                <div className="rounded-md bg-neutral-50 p-3"><p className="whitespace-pre-line">{open.text}</p><AttachmentList className="mt-1 text-sm text-muted" names={open.attachments} urls={open.attachmentUrls} /></div>
                {open.replies.map((r) => <div key={r.id} className={`rounded-md p-3 ${r.role === "staff" ? "bg-accent-50" : "bg-neutral-50"}`}><p className="text-sm font-medium">{r.byName} <span className="font-normal text-muted">· {formatDateTime(r.createdAt, "datetime", user?.timeZone)}</span></p><p className="whitespace-pre-line">{r.text}</p></div>)}
              </div>
              {open.rating && <p className="mt-2 text-sm" role="status">The learner rated the last answer {open.rating === "helpful" ? "helpful" : "not helpful"}.</p>}
              {error && <p role="alert" className="mt-3 rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
              {user && can(user, "doubt.answer") && (
                <form noValidate className="mt-4 grid gap-3 rounded-2xl border border-accent-100 bg-accent-50 p-4" onSubmit={async (e) => {
                  e.preventDefault();
                  setError("");
                  if (reply.trim().length < 5) return setError("Write an answer of at least 5 characters.");
                  try { await staffReplyDoubt(open.id, user.id, reply); setReply(""); toast.success("Answer sent"); } catch (err) { setError(errorMessage(err)); }
                }}>
                  <Textarea label="Your answer" rows={4} value={reply} onChange={(e) => setReply(e.target.value)} />
                  <div className="flex flex-wrap justify-end gap-2">{(open.status === "open" || open.status === "reopened") && <Button type="button" variant="secondary" onClick={() => staffTakeDoubt(open.id).catch((err) => setError(errorMessage(err)))}>Mark in progress</Button>}<Button type="submit">Send answer</Button></div>
                </form>
              )}
            </>
          )}
        </section>
      </div>
    </NeedPermission>
  );
}

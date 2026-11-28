"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { DOUBT_STATUS } from "~/components/support/status";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/EmptyState";
import { Select } from "~/components/ui/fields";
import { formatDateTime } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { DOUBT_QUOTA, DOUBT_SLA_HOURS, generalDoubtsThisMonth, planTier } from "~/lib/services/doubts";
import { useNow } from "~/lib/useNow";

export default function DoubtsPage() {
  const { user } = useCurrentUser();
  const app = useAppState((s) => s);
  const now = useNow(60_000);
  const [status, setStatus] = useState("");
  const zone = user?.timeZone ?? "Asia/Kolkata";
  const mine = useMemo(() => app.doubts.filter((d) => d.userId === user?.id && (!status || d.status === status)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [app.doubts, user, status]);
  const when = new Date(now ?? 0);
  const tier = planTier(app, user?.id, when);
  const used = user ? generalDoubtsThisMonth(app, user.id, when) : 0;
  const courseName = (id?: string) => app.courses.find((c) => c.id === id)?.title;

  return (
    <>
      <PageTitle>Doubts</PageTitle>
      <PageHeader title="Doubts" description="Ask an instructor. Questions about a course you own are unlimited." actions={<Button href="/doubts/new">Ask a doubt</Button>} />
      <p className="mb-4 rounded-md border border-neutral-200 bg-white p-3 text-sm" role="status">
        General questions this month: <strong>{used} of {DOUBT_QUOTA[tier]}</strong>. Expected answer within <strong>{DOUBT_SLA_HOURS[tier]} hours</strong>.{" "}
        {tier === "none" && <Link className="underline" href="/membership">Members get more questions and faster answers.</Link>}
      </p>
      <div className="mb-4 max-w-xs"><Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All" options={Object.entries(DOUBT_STATUS).map(([value, v]) => ({ value, label: v.label }))} /></div>
      {mine.length === 0 ? <EmptyState title="No doubts yet" description="Stuck on a lesson or a method? Ask and an instructor will reply." action={<Button href="/doubts/new">Ask a doubt</Button>} /> : (
        <ul className="grid gap-3">
          {mine.map((d) => {
            const waiting = d.status === "open" || d.status === "in_progress" || d.status === "reopened";
            const due = new Date(new Date(d.createdAt).getTime() + DOUBT_SLA_HOURS[tier] * 3600e3).toISOString();
            return (
              <li key={d.id} className="rounded-lg border border-neutral-200 bg-white p-4">
                <div className="flex flex-wrap items-center gap-2"><h2 className="font-display text-lg font-semibold"><Link className="hover:underline" href={`/doubts/${d.id}`}>{d.title ?? d.text.slice(0, 70)}</Link></h2><Badge tone={DOUBT_STATUS[d.status].tone}>{DOUBT_STATUS[d.status].label}</Badge></div>
                <p className="mt-1 text-sm text-muted">{courseName(d.courseId) ?? "General question"} · asked {formatDateTime(d.createdAt, "date", zone)} · {d.replies.length} {d.replies.length === 1 ? "reply" : "replies"}{waiting && <> · reply expected by {formatDateTime(due, "datetime", zone)}</>}</p>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

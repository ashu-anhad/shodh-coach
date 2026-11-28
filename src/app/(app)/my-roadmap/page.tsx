"use client";

import Link from "next/link";
import { useMemo } from "react";

import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { courseProgressPct } from "~/lib/selectors";
import { setStage } from "~/lib/services/account";
import { toast } from "~/lib/toast";

export default function MyRoadmapPage() {
  const { user } = useCurrentUser();
  const stages = useAppState((s) => s.stages);
  const courses = useAppState((s) => s.courses);
  const enrolments = useAppState((s) => s.enrolments);
  const progress = useAppState((s) => s.progress);
  const current = user?.profile?.stageId;

  const rows = useMemo(
    () => stages.map((s) => {
      const inStage = courses.filter((c) => c.status === "published" && c.stageId === s.id);
      const owned = inStage.filter((c) => enrolments.some((e) => e.userId === user?.id && e.courseId === c.id && e.status === "active"));
      const done = owned.filter((c) => courseProgressPct(progress, user?.id, c) === 100).length;
      return { s, total: inStage.length, owned: owned.length, done };
    }),
    [stages, courses, enrolments, progress, user],
  );

  if (!user) return null;
  return (
    <>
      <PageTitle>My roadmap</PageTitle>
      <PageHeader title="My roadmap" description="Your eight stages. We highlight where you are; change it any time." />
      <ol className="grid gap-3">
        {rows.map(({ s, total, owned, done }) => {
          const isCurrent = s.id === current;
          return (
            <li key={s.id} className={`rounded-lg border bg-white p-4 ${isCurrent ? "border-accent shadow-sm" : "border-neutral-200"}`} aria-current={isCurrent ? "step" : undefined}>
              <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-semibold">{s.id}. {s.title}</h2>{isCurrent && <Badge tone="accent">You are here</Badge>}{s.id < (current ?? 0) && <Badge tone="success">Passed</Badge>}</div>
              <p className="mt-1 text-sm text-muted">{s.summary}</p>
              <p className="mt-2 text-sm">{owned} of {total} courses started, {done} completed</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" href={`/courses?stage=${s.id}`}>Courses for this stage</Button>
                {!isCurrent && <Button size="sm" variant="ghost" onClick={async () => { await setStage(s.id); toast.success(`Your stage is now ${s.title}`); }}>Set as my stage</Button>}
              </div>
            </li>
          );
        })}
      </ol>
      <p className="mt-6 text-sm text-muted">Want the full public view? <Link className="underline" href="/roadmap">See the PhD roadmap</Link>.</p>
    </>
  );
}

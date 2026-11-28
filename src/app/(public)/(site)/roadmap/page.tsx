"use client";

import Link from "next/link";
import { useMemo } from "react";

import { CourseCard } from "~/components/catalogue/Cards";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { formatDateTime } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import { instructorsOf, publishedCourses } from "~/lib/selectors";

export default function RoadmapPage() {
  const stages = useAppState((s) => s.stages);
  const courses = useAppState((s) => s.courses);
  const sessions = useAppState((s) => s.sessions);
  const resources = useAppState((s) => s.resources);
  const users = useAppState((s) => s.users);
  const live = useMemo(() => publishedCourses(courses), [courses]);

  return (
    <>
      <PageTitle>PhD roadmap</PageTitle>
      <PageHeader title="Your PhD roadmap" description="Eight stages from the entrance exam to the viva. Find where you are and see what helps next." />
      <nav aria-label="Jump to a stage" className="mb-8 flex flex-wrap gap-2">
        {stages.map((s) => <a key={s.id} href={`#stage-${s.id}`} className="inline-flex min-h-tap items-center rounded-full border border-neutral-300 bg-white px-3 text-sm font-medium hover:bg-neutral-100">{s.id}. {s.title}</a>)}
      </nav>
      <ol className="grid gap-10">
        {stages.map((s) => {
          const stageCourses = live.filter((c) => c.stageId === s.id).slice(0, 3);
          const next = sessions.find((x) => x.stageId === s.id && x.status === "scheduled");
          const resCount = resources.filter((r) => r.stageId === s.id).length;
          return (
            <li key={s.id} id={`stage-${s.id}`} className="scroll-mt-24">
              <section aria-labelledby={`h-${s.id}`}>
                <p className="text-sm font-semibold text-accent-800">Stage {s.id}</p>
                <h2 id={`h-${s.id}`} className="text-2xl font-semibold">{s.title}</h2>
                <p className="mt-1 max-w-2xl text-muted">{s.summary}</p>
                {stageCourses.length > 0 && (
                  <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {stageCourses.map((c) => <li key={c.id} className="flex"><div className="flex w-full"><CourseCard course={c} instructors={instructorsOf(c, users).map((u) => u.fullName).join(", ")} /></div></li>)}
                  </ul>
                )}
                <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
                  <Button size="sm" variant="secondary" href={`/courses?stage=${s.id}`}>All {s.title} courses</Button>
                  {resCount > 0 && <Link href={`/resources?stage=${s.id}`} className="underline">{resCount} free and member resources</Link>}
                  {next && <Link href={`/live/${next.slug}`} className="underline">Next session: {next.title}, {formatDateTime(next.startsAt, "date")}</Link>}
                </div>
              </section>
            </li>
          );
        })}
      </ol>
    </>
  );
}

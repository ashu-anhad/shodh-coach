"use client";

import Link from "next/link";
import { useMemo } from "react";

import { CourseCard, CourseCover } from "~/components/catalogue/Cards";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/EmptyState";
import { formatDateTime } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { courseProgressPct, instructorsOf, nextLesson } from "~/lib/selectors";
import { SectionHeading } from "~/components/ui/Section";

export default function DashboardPage() {
  const { user } = useCurrentUser();
  const courses = useAppState((s) => s.courses);
  const enrolments = useAppState((s) => s.enrolments);
  const progress = useAppState((s) => s.progress);
  const sessions = useAppState((s) => s.sessions);
  const registrations = useAppState((s) => s.registrations);
  const certificates = useAppState((s) => s.certificates);
  const stages = useAppState((s) => s.stages);
  const users = useAppState((s) => s.users);

  const mine = useMemo(() => {
    if (!user) return [];
    return enrolments
      .filter((e) => e.userId === user.id && e.status === "active")
      .map((e) => ({ e, course: courses.find((c) => c.id === e.courseId) }))
      .filter((x): x is { e: typeof x.e; course: NonNullable<typeof x.course> } => !!x.course)
      .map((x) => ({ ...x, pct: courseProgressPct(progress, user.id, x.course) }));
  }, [user, enrolments, courses, progress]);

  const resume = useMemo(() => {
    const inProgress = mine.filter((m) => m.pct < 100);
    const last = (id: string) => progress.filter((p) => p.userId === user?.id && p.courseId === id).map((p) => p.completedAt ?? "").sort().at(-1) ?? "";
    return [...inProgress].sort((a, b) => last(b.course.id).localeCompare(last(a.course.id)))[0];
  }, [mine, progress, user]);

  const upcoming = useMemo(() => {
    if (!user) return [];
    const ids = new Set(registrations.filter((r) => r.userId === user.id && r.status === "registered").map((r) => r.sessionId));
    return sessions.filter((s) => ids.has(s.id) && s.status === "scheduled").sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 3);
  }, [user, registrations, sessions]);

  const stage = stages.find((s) => s.id === user?.profile?.stageId);
  const recommended = useMemo(() => {
    const owned = new Set(mine.map((m) => m.course.id));
    return courses.filter((c) => c.status === "published" && c.stageId === stage?.id && !owned.has(c.id)).slice(0, 3);
  }, [courses, mine, stage]);
  const doubts = useAppState((s) => s.doubts);
  const openDoubts = doubts.filter((d) => d.userId === user?.id && d.status !== "resolved").length;
  const certCount = certificates.filter((c) => c.userId === user?.id && c.status === "valid").length;

  if (!user) return null;
  return (
    <>
      <PageTitle>My Learning</PageTitle>
      <PageHeader title={`Welcome back, ${user.fullName.split(" ")[0]}`} description={stage ? `You are at Stage ${stage.id}: ${stage.title}.` : "Pick a course to get started."} actions={<Button variant="secondary" href="/my-roadmap">My roadmap</Button>} />

      {resume && (
        <section aria-labelledby="resume" className="mb-8 flex flex-col gap-4 rounded-xl border border-accent-100 bg-accent-50 p-4 sm:flex-row sm:items-center">
          <CourseCover course={resume.course} className="w-full sm:w-48" />
          <div className="flex-1">
            <h2 id="resume" className="text-sm font-semibold tracking-wide text-accent-800 uppercase">Continue where you left off</h2>
            <p className="mt-1 font-display text-xl font-semibold">{resume.course.title}</p>
            <p className="text-sm text-muted">Next: {nextLesson(progress, user.id, resume.course)?.title} · {resume.pct}% complete</p>
          </div>
          <Button href={`/learn/${resume.course.slug}`}>Resume</Button>
        </section>
      )}

      <section aria-labelledby="courses" className="mb-8">
        <SectionHeading id="courses" icon="book" tone="teal" title="My courses" className="mb-4" />
        {mine.length === 0 ? (
          <EmptyState title="You have no courses yet" description="Start with the free roadmap course or browse by stage." action={<Button href="/courses">Browse courses</Button>} />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {mine.map(({ course, pct }) => (
              <li key={course.id} className="rounded-lg border border-neutral-200 bg-white p-3">
                <Link href={`/learn/${course.slug}`} className="block">
                  <CourseCover course={course} />
                  <h3 className="mt-3 line-clamp-2 font-display text-lg font-semibold">{course.title}</h3>
                </Link>
                <div className="mt-2 h-2 overflow-hidden rounded bg-neutral-200" role="progressbar" aria-label={`${course.title} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><div className="h-full rounded bg-gradient-to-r from-accent to-highlight" style={{ width: `${pct}%` }} /></div>
                <p className="mt-1 text-sm text-muted">{pct === 100 ? "Completed" : `${pct}% complete`}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mb-8 grid gap-6 lg:grid-cols-3">
        <section aria-labelledby="up" className="rounded-lg border border-neutral-200 bg-white p-4 lg:col-span-2">
          <h2 id="up" className="text-lg font-semibold">Upcoming sessions</h2>
          {upcoming.length === 0 ? <p className="mt-2 text-muted">Nothing booked. <Link className="underline" href="/live">See live sessions</Link>.</p> : (
            <ul className="mt-2 divide-y divide-neutral-200">{upcoming.map((s) => <li key={s.id} className="py-2"><Link className="font-medium underline" href={`/live/${s.slug}`}>{s.title}</Link><p className="text-sm text-muted">{formatDateTime(s.startsAt)} IST</p></li>)}</ul>
          )}
        </section>
        <section aria-labelledby="quick" className="rounded-lg border border-neutral-200 bg-white p-4">
          <h2 id="quick" className="text-lg font-semibold">At a glance</h2>
          <dl className="mt-2 grid grid-cols-2 gap-2 text-sm"><dt className="text-muted">Courses</dt><dd className="font-semibold">{mine.length}</dd><dt className="text-muted">Certificates</dt><dd className="font-semibold">{certCount}</dd><dt className="text-muted">Open doubts</dt><dd className="font-semibold">{openDoubts}</dd></dl>
          <Link href="/doubts" className="mt-3 inline-block text-sm underline">Ask a doubt</Link>
        </section>
      </div>

      {recommended.length > 0 && (
        <section aria-labelledby="rec">
          <SectionHeading id="rec" icon="map" tone="marigold" title={<>Recommended for {stage?.title}</>} className="mb-4" />
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{recommended.map((c) => <li key={c.id} className="flex"><div className="flex w-full"><CourseCard course={c} instructors={instructorsOf(c, users).map((u) => u.fullName).join(", ")} /></div></li>)}</ul>
        </section>
      )}
    </>
  );
}

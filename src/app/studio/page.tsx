"use client";

import Link from "next/link";
import { useMemo } from "react";

import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { COURSE_STATUS } from "~/components/studio/status";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { type Column, Table } from "~/components/ui/Table";
import { formatDateTime, formatPaise } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { can } from "~/lib/permissions";
import { type CourseInsights, courseInsights, scopedCourses } from "~/lib/studio";
import type { Course } from "~/lib/types";
import { SectionHeading } from "~/components/ui/Section";

function Tile({ label, value, href, hint }: { label: string; value: string | number; href?: string; hint?: string }) {
  const body = <><dt className="text-sm text-muted">{label}</dt><dd className="mt-1 text-2xl font-semibold">{value}</dd>{hint && <p className="mt-1 text-xs text-muted">{hint}</p>}</>;
  return <div className="rounded-lg border border-neutral-200 bg-white p-4">{href ? <Link href={href} className="block hover:underline">{body}</Link> : body}</div>;
}

export default function StudioHomePage() {
  const { user } = useCurrentUser();
  const app = useAppState((s) => s);
  const rows = useMemo(() => scopedCourses(app, user).map((c) => ({ course: c, i: courseInsights(app, c) })), [app, user]);
  if (!user) return null;

  const manage = can(user, "course.manage_own") || can(user, "course.manage");
  const mine = rows.filter((r) => r.course.status !== "archived");
  const totals = mine.reduce((a, r) => ({ learners: a.learners + r.i.enrolled, revenue: a.revenue + r.i.revenuePaise, grading: a.grading + r.i.pendingGrading, doubts: a.doubts + r.i.openDoubts }), { learners: 0, revenue: 0, grading: 0, doubts: 0 });
  const rated = mine.filter((r) => r.course.ratingCount > 0);
  const avgRating = rated.length ? (rated.reduce((s, r) => s + r.course.rating, 0) / rated.length).toFixed(1) : "None yet";
  const upcoming = app.sessions.filter((s) => s.status === "scheduled" && (can(user, "session.manage") || s.hostIds.includes(user.id))).sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 4);
  const drafts = mine.filter((r) => r.course.status === "draft" || r.course.status === "in_review");

  const columns: Column<{ course: Course; i: CourseInsights }>[] = [
    { key: "t", header: "Course", render: (r) => <Link className="font-medium underline" href={`/studio/courses/${r.course.id}`}>{r.course.title}</Link> },
    { key: "s", header: "Status", render: (r) => <Badge tone={COURSE_STATUS[r.course.status].tone}>{COURSE_STATUS[r.course.status].label}</Badge> },
    { key: "l", header: "Learners", align: "right", render: (r) => r.i.enrolled },
    { key: "c", header: "Completed", align: "right", render: (r) => `${r.i.completionPct}%` },
    { key: "p", header: "Avg progress", align: "right", render: (r) => <span className="inline-flex items-center gap-2"><span className="h-2 w-16 overflow-hidden rounded bg-neutral-200" aria-hidden="true"><span className="block h-full bg-accent" style={{ width: `${r.i.avgProgressPct}%` }} /></span>{r.i.avgProgressPct}%</span> },
    { key: "q", header: "Avg quiz", align: "right", render: (r) => (r.i.avgQuizPct === null ? "None" : `${r.i.avgQuizPct}%`) },
    { key: "r", header: "Rating", align: "right", render: (r) => (r.course.ratingCount ? `${r.course.rating.toFixed(1)} (${r.course.ratingCount})` : "None") },
    { key: "v", header: "Sales", align: "right", render: (r) => formatPaise(r.i.revenuePaise) },
  ];

  return (
    <>
      <PageTitle>Instructor studio</PageTitle>
      <PageHeader title={`Welcome, ${user.fullName}`} description="What needs you, and how your courses are doing." actions={manage ? <Button href="/studio/courses">Manage courses</Button> : undefined} />
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {manage && <Tile label="Learners" value={totals.learners} hint={`${mine.length} courses`} />}
        {can(user, "assignment.grade") && <Tile label="To grade" value={totals.grading} href="/studio/grading" />}
        {can(user, "doubt.answer") && <Tile label="Open doubts" value={totals.doubts} href="/studio/doubts" />}
        {manage && <Tile label="Average rating" value={avgRating} />}
        {manage && <Tile label="Course sales" value={formatPaise(totals.revenue)} hint="Direct purchases, after discounts" />}
      </dl>

      {drafts.length > 0 && <section aria-labelledby="drafts" className="mt-8"><SectionHeading id="drafts" icon="chart" tone="teal" title="In progress" className="mb-4" />
        <ul className="grid gap-2">{drafts.map((r) => <li key={r.course.id} className="flex flex-wrap items-center gap-2 rounded-md border border-neutral-200 bg-white p-3"><Link className="font-medium underline" href={`/studio/courses/${r.course.id}`}>{r.course.title}</Link><Badge tone={COURSE_STATUS[r.course.status].tone}>{COURSE_STATUS[r.course.status].label}</Badge>{r.course.reviewNote && <span className="text-sm text-danger">Needs changes: {r.course.reviewNote}</span>}</li>)}</ul></section>}

      {manage && mine.length > 0 && <section aria-labelledby="insights" className="mt-8"><SectionHeading id="insights" icon="book" tone="marigold" title="Course insights" className="mb-4" /><Table caption="Insights for each of your courses" columns={columns} rows={mine} rowKey={(r) => r.course.id} /></section>}

      {upcoming.length > 0 && <section aria-labelledby="up" className="mt-8"><SectionHeading id="up" icon="video" tone="rose" title="Upcoming sessions" className="mb-4" />
        <ul className="grid gap-2">{upcoming.map((s) => <li key={s.id} className="rounded-md border border-neutral-200 bg-white p-3"><Link className="font-medium underline" href={`/studio/sessions/${s.id}`}>{s.title}</Link><p className="text-sm text-muted">{formatDateTime(s.startsAt, "datetime", user.timeZone)} · {s.registered}{s.capacity ? ` of ${s.capacity}` : ""} registered</p></li>)}</ul></section>}
    </>
  );
}

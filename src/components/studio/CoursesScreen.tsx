"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";

import { CoverArt } from "~/components/catalogue/Cards";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/EmptyState";
import { Input } from "~/components/ui/fields";
import { formatPaise } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { can } from "~/lib/permissions";
import { allLessons } from "~/lib/selectors";
import { courseReadiness, scopedCourses } from "~/lib/studio";
import type { Course } from "~/lib/types";
import { CourseActions } from "./CourseActions";
import { useCoursesBase } from "./courseBase";
import { NewCourseDialog } from "./NewCourseDialog";
import { COURSE_STATUS } from "./status";

type Filter = "active" | Course["status"];
const FILTERS: { id: Filter; label: string }[] = [
  { id: "active", label: "All" }, { id: "draft", label: "Drafts" }, { id: "in_review", label: "In review" },
  { id: "published", label: "Live" }, { id: "unlisted", label: "Unlisted" }, { id: "archived", label: "Archived" },
];
const isFilter = (s: string | null): s is Filter => FILTERS.some((f) => f.id === s);

/** The "New course" button with its dialog. */
export function NewCourseButton({ size }: { size?: "sm" | "md" | "lg" }) {
  const [open, setOpen] = useState(false);
  return <><Button size={size} onClick={() => setOpen(true)}>+ New course</Button>{open && <NewCourseDialog open onClose={() => setOpen(false)} />}</>;
}

/**
 * One list of courses for Admin and Studio: status filters with counts, search, and the next step for each course.
 * Managers see every course; instructors see their own. The filter is kept in the address (?status=) so Back returns to it.
 */
export function CoursesScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const base = useCoursesBase();
  const { user } = useCurrentUser();
  const app = useAppState((s) => s);
  const [query, setQuery] = useState("");
  const raw = params.get("status");
  const filter: Filter = isFilter(raw) ? raw : "active";
  const manage = !!user && can(user, "course.manage");

  const mine = useMemo(() => scopedCourses(app, user), [app, user]);
  const counts = useMemo(() => {
    const c: Record<Filter, number> = { active: 0, draft: 0, in_review: 0, published: 0, unlisted: 0, archived: 0 };
    for (const x of mine) { c[x.status]++; if (x.status !== "archived") c.active++; }
    return c;
  }, [mine]);
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const names = (c: Course) => c.instructorIds.map((id) => app.users.find((u) => u.id === id)?.fullName ?? "").join(" ");
    return mine
      .filter((c) => (filter === "active" ? c.status !== "archived" : c.status === filter))
      .filter((c) => !q || `${c.title} ${names(c)}`.toLowerCase().includes(q))
      .sort((a, b) => order(a) - order(b) || a.title.localeCompare(b.title));
  }, [mine, filter, query, app.users]);

  const setFilter = (f: Filter) => router.replace(f === "active" ? pathname : `${pathname}?status=${f}`, { scroll: false });

  if (mine.length === 0) {
    return <EmptyState title="No courses yet" description="Create your first course. It stays a Draft, visible only to the course team, until it is published." action={<NewCourseButton />} />;
  }

  return (
    <div className="grid min-w-0 gap-4">
      {manage && counts.in_review > 0 && filter !== "in_review" && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200 bg-warning-50 p-3">
          <p className="text-warning-800"><strong>{counts.in_review} {counts.in_review === 1 ? "course is" : "courses are"} waiting for your review.</strong></p>
          <Button size="sm" variant="secondary" onClick={() => setFilter("in_review")}>Review now</Button>
        </div>
      )}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div role="group" aria-label="Show courses" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}
              className={`inline-flex min-h-tap shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium ${filter === f.id ? "border-accent bg-accent text-accent-fg" : "border-neutral-300 bg-white hover:bg-neutral-100"}`}>
              {f.label}<span className={`rounded-full px-2 text-xs ${filter === f.id ? "bg-white font-semibold text-accent-800" : "bg-neutral-100"}`}>{counts[f.id]}</span>
            </button>
          ))}
        </div>
        <div className="w-full lg:w-72"><Input label="Search courses" hideLabel type="search" placeholder="Search by title or instructor" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
      </div>

      <p className="sr-only" role="status">{list.length} {list.length === 1 ? "course" : "courses"} shown</p>
      {list.length === 0 ? (
        <EmptyState title={query ? "No courses match your search" : `No ${FILTERS.find((f) => f.id === filter)?.label.toLowerCase()} courses`} description={query ? "Try another word, or clear the search." : undefined} action={query ? <Button variant="secondary" onClick={() => setQuery("")}>Clear search</Button> : undefined} />
      ) : (
        <ul className="grid gap-3">
          {list.map((c) => <CourseRow key={c.id} course={c} href={`${base}/${c.id}`} />)}
        </ul>
      )}
    </div>
  );
}

/** Courses that need someone come first: in review, then drafts, then live, unlisted and archived. */
const order = (c: Course) => ({ in_review: 0, draft: 1, published: 2, unlisted: 3, archived: 4 })[c.status];

function CourseRow({ course: c, href }: { course: Course; href: string }) {
  const app = useAppState((s) => s);
  const ready = courseReadiness(app, c);
  const lessons = allLessons(c).length;
  const learners = app.enrolments.filter((e) => e.courseId === c.id && e.status === "active").length;
  const instructors = c.instructorIds.map((id) => app.users.find((u) => u.id === id)?.fullName).filter(Boolean).join(", ");
  const status = COURSE_STATUS[c.status];

  return (
    <li className="flex flex-col gap-3 rounded-lg border border-neutral-200 bg-white p-3 sm:flex-row sm:items-center">
      <Link href={href} tabIndex={-1} aria-hidden="true" className="hidden shrink-0 sm:block"><CoverArt hue={c.hue} className="w-28 rounded-md" /></Link>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-display text-lg font-semibold"><Link className="hover:underline" href={href}>{c.title}</Link></h2>
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>
        <p className="mt-0.5 text-sm text-muted">{[instructors, `${lessons} ${lessons === 1 ? "lesson" : "lessons"}`, c.pricePaise ? formatPaise(c.pricePaise) : "Free", `${learners} ${learners === 1 ? "learner" : "learners"}`].filter(Boolean).join(" · ")}</p>
        {c.status === "draft" && c.reviewNote ? <p className="mt-1 text-sm text-danger-800"><strong>Sent back:</strong> {c.reviewNote}</p>
          : (c.status === "draft" || c.status === "in_review") && <p className={`mt-1 text-sm ${ready.ok ? "text-success-800" : "text-warning-800"}`}>{ready.ok ? "✓ Ready to publish" : `${ready.items.length} ${ready.items.length === 1 ? "thing" : "things"} to finish before publishing`}</p>}
      </div>
      <div className="shrink-0">
        <CourseActions course={c} size="sm" onlyWhenReady extraPrimary={<Button size="sm" variant={(c.status === "draft" || c.status === "in_review") && !ready.ok ? "primary" : "secondary"} href={href}>{c.status === "draft" ? "Continue editing" : c.status === "in_review" ? "Open" : "Edit"}<span className="sr-only">: {c.title}</span></Button>} />
      </div>
    </li>
  );
}

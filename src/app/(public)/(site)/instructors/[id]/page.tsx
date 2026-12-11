"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo } from "react";

import { CourseCard } from "~/components/catalogue/Cards";
import { NotFoundPage } from "~/components/layout/ErrorPages";
import { PageTitle } from "~/components/layout/PageTitle";
import { useAppState } from "~/lib/hooks";
import { instructorsOf } from "~/lib/selectors";
import { SectionHeading } from "~/components/ui/Section";

export default function InstructorPage() {
  const { id } = useParams<{ id: string }>();
  const users = useAppState((s) => s.users);
  const profiles = useAppState((s) => s.instructors);
  const courses = useAppState((s) => s.courses);
  const mentors = useAppState((s) => s.mentors);
  const user = users.find((u) => u.id === id);
  const profile = profiles.find((p) => p.userId === id);
  const taught = useMemo(() => courses.filter((c) => c.status === "published" && c.instructorIds.includes(id)), [courses, id]);
  if (!user || !profile) return <NotFoundPage />;
  const isMentor = mentors.some((m) => m.userId === id);
  return (
    <>
      <PageTitle>{user.fullName}</PageTitle>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted"><Link href="/instructors" className="underline">Instructors</Link></nav>
      <h1 className="text-3xl font-semibold">{user.fullName}</h1>
      <p className="mt-1 text-lg text-muted">{profile.headline}</p>
      <p className="mt-4 max-w-3xl whitespace-pre-line">{profile.bio}</p>
      {profile.credentials.length > 0 && <><SectionHeading icon="award" tone="teal" title="Credentials" className="mt-6" /><ul className="mt-2 list-disc pl-5">{profile.credentials.map((c) => <li key={c}>{c}</li>)}</ul></>}
      {isMentor && <p className="mt-4"><Link href={`/mentors/${id}`} className="underline">Book a 1:1 mentoring session with {user.fullName}</Link></p>}
      <SectionHeading icon="book" tone="marigold" title="Courses" className="mt-8 mb-4" />
      {taught.length === 0 ? <p className="text-muted">No published courses yet.</p> : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {taught.map((c) => <li key={c.id} className="flex"><div className="flex w-full"><CourseCard course={c} instructors={instructorsOf(c, users).map((u) => u.fullName).join(", ")} /></div></li>)}
        </ul>
      )}
    </>
  );
}

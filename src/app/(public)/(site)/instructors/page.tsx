"use client";

import Link from "next/link";
import { useMemo } from "react";

import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { useAppState } from "~/lib/hooks";

export default function InstructorsPage() {
  const users = useAppState((s) => s.users);
  const profiles = useAppState((s) => s.instructors);
  const courses = useAppState((s) => s.courses);
  const list = useMemo(
    () => profiles.map((p) => ({ p, user: users.find((u) => u.id === p.userId) })).filter((x) => !!x.user)
      .map(({ p, user }) => ({ p, user: user!, count: courses.filter((c) => c.status === "published" && c.instructorIds.includes(p.userId)).length })),
    [profiles, users, courses],
  );
  return (
    <>
      <PageTitle>Instructors</PageTitle>
      <PageHeader title="Our instructors" description="PhD-qualified supervisors, reviewers and practitioners." />
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {list.map(({ p, user, count }) => (
          <li key={p.userId} className="rounded-lg border border-neutral-200 bg-white p-4">
            <Link href={`/instructors/${p.userId}`} className="font-display text-lg font-semibold underline">{user.fullName}</Link>
            <p className="text-sm text-muted">{p.headline}</p>
            <p className="mt-2 line-clamp-3 text-sm">{p.bio}</p>
            <p className="mt-3 text-sm text-muted">{count} {count === 1 ? "course" : "courses"}</p>
          </li>
        ))}
      </ul>
    </>
  );
}

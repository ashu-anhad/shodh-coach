"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { Stars } from "~/components/catalogue/Cards";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Input } from "~/components/ui/fields";
import { formatPaise } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import { rank } from "~/lib/search";

export default function MentorsPage() {
  const mentors = useAppState((s) => s.mentors);
  const users = useAppState((s) => s.users);
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const withName = mentors.map((m) => ({ m, name: users.find((u) => u.id === m.userId)?.fullName ?? "" }));
    return q ? rank(withName, q, ({ m, name }) => [{ text: name, weight: 3 }, { text: m.expertise, weight: 2 }, { text: m.tools, weight: 2 }, { text: m.headline, weight: 1 }]) : withName;
  }, [mentors, users, q]);
  return (
    <>
      <PageTitle>Mentors</PageTitle>
      <PageHeader title="1:1 mentoring" description="Book a 30 or 60 minute session with an expert on your topic, method or tool." />
      <div className="mb-4 max-w-md"><Input label="Search by name, topic or tool" type="search" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {list.length === 0 && <p className="text-muted">No mentors match your search.</p>}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {list.map(({ m, name }) => (
          <li key={m.userId} className="flex flex-col rounded-lg border border-neutral-200 bg-white p-4">
            <Link href={`/mentors/${m.userId}`} className="font-display text-lg font-semibold underline">{name}</Link>
            <p className="text-sm text-muted">{m.headline}</p>
            <div className="mt-2"><Stars rating={m.rating} count={m.ratingCount} /></div>
            <p className="mt-2 text-sm">{m.expertise.join(", ")}</p>
            <p className="mt-auto pt-3 text-sm text-muted">From {formatPaise(m.price30Paise)} for 30 min</p>
          </li>
        ))}
      </ul>
    </>
  );
}

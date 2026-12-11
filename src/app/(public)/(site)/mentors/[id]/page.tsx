"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";

import { Stars } from "~/components/catalogue/Cards";
import { NotFoundPage } from "~/components/layout/ErrorPages";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { formatPaise } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import { slotsFor } from "~/lib/services/mentoring";
import { groupByLocalDay } from "~/lib/slots";
import { SectionHeading } from "~/components/ui/Section";

export default function MentorPage() {
  const { id } = useParams<{ id: string }>();
  const mentor = useAppState((s) => s.mentors.find((m) => m.userId === id));
  const user = useAppState((s) => s.users.find((u) => u.id === id));
  const app = useAppState((s) => s);
  const zone = useAppState((s) => s.users.find((u) => u.id === s.sessionUserId)?.timeZone) ?? "Asia/Kolkata";
  const [duration, setDuration] = useState<30 | 60>(30);
  // Slots are computed once per page view so they do not shift while the page is open.
  const [now] = useState(() => new Date());
  const days = useMemo(
    () => (mentor ? groupByLocalDay(slotsFor(app, mentor, now, duration), zone) : []),
    [app, mentor, now, duration, zone],
  );
  if (!mentor || !user) return <NotFoundPage />;
  const time = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: zone });

  return (
    <>
      <PageTitle>{user.fullName}</PageTitle>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted"><Link href="/mentors" className="underline">Mentors</Link></nav>
      <h1 className="text-3xl font-semibold">{user.fullName}</h1>
      <p className="mt-1 text-lg text-muted">{mentor.headline}</p>
      <div className="mt-2"><Stars rating={mentor.rating} count={mentor.ratingCount} /></div>
      <p className="mt-4 max-w-3xl whitespace-pre-line">{mentor.bio}</p>
      <dl className="mt-4 grid max-w-xl gap-1 text-sm sm:grid-cols-[8rem_1fr]">
        <dt className="font-medium">Expertise</dt><dd>{mentor.expertise.join(", ")}</dd>
        <dt className="font-medium">Tools</dt><dd>{mentor.tools.join(", ")}</dd>
        <dt className="font-medium">Languages</dt><dd>{mentor.languages.join(", ")}</dd>
      </dl>

      <section aria-labelledby="slots" className="mt-8">
        <SectionHeading id="slots" icon="calendar" tone="teal" title={<>Available times (next 14 days, {zone === "Asia/Kolkata" ? "IST" : zone})</>} />
        <div role="group" aria-label="Session length" className="mt-3 flex gap-2">
          {([30, 60] as const).map((d) => (
            <button key={d} type="button" aria-pressed={duration === d} onClick={() => setDuration(d)} className={`min-h-tap rounded-md border px-4 text-sm font-medium ${duration === d ? "border-accent bg-accent text-accent-fg" : "border-neutral-300 bg-white"}`}>
              {d} min · {formatPaise(d === 30 ? mentor.price30Paise : mentor.price60Paise)}
            </button>
          ))}
        </div>
        {days.length === 0 ? <p className="mt-4 text-muted">No open times in the next 14 days.</p> : (
          <ul className="mt-4 grid gap-4">
            {days.map((d) => (
              <li key={d.day}>
                <h3 className="font-medium">{d.day}</h3>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {d.slots.map((s) => (
                    <li key={s.start}><Button size="sm" variant="secondary" href={`/mentoring/book/${id}?start=${encodeURIComponent(s.start)}&d=${duration}`}>{time.format(new Date(s.start))}</Button></li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

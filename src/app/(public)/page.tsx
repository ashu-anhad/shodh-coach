"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { BundleCard, CourseCard, CoverArt, SessionCard, Stars } from "~/components/catalogue/Cards";
import { StageStrip } from "~/components/catalogue/StageStrip";
import { Icon } from "~/components/layout/Icon";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { useAppState } from "~/lib/hooks";
import { instructorsOf, publishedCourses } from "~/lib/selectors";
import { SectionHeading } from "~/components/ui/Section";

/** The brand's three colours in turn: teal, marigold, rose. */
const ICON_TONES = ["bg-accent-100 text-accent-800", "bg-highlight-50 text-highlight-fg", "bg-rose-50 text-rose-800"];

const WHY = [
  { icon: "map", title: "Organised by PhD stage", text: "Follow the roadmap from topic to viva instead of hunting through a random catalogue." },
  { icon: "video", title: "Courses, live sessions and support together", text: "Recorded lessons, weekly live clinics and human help when you are stuck, in one place." },
  { icon: "award", title: "Led by PhD-qualified experts", text: "Taught by supervisors and reviewers who know what examiners and journals expect." },
  { icon: "users", title: "Community and accountability", text: "Study circles and writing sessions that beat the isolation of research." },
] as const;

export default function HomePage() {
  const router = useRouter();
  const content = useAppState((s) => s.siteContent);
  const on = (id: string) => content.homeSections.find((x) => x.id === id)?.enabled !== false;
  const [q, setQ] = useState("");
  const stages = useAppState((s) => s.stages);
  const courses = useAppState((s) => s.courses);
  const bundles = useAppState((s) => s.bundles);
  const sessions = useAppState((s) => s.sessions);
  const users = useAppState((s) => s.users);
  const instructors = useAppState((s) => s.instructors);
  const testimonials = useAppState((s) => s.testimonials);

  const featured = useMemo(() => {
    const live = publishedCourses(courses);
    return ["c12", "c18", "c05", "c07", "c02", "c00"].map((id) => live.find((c) => c.id === id)).filter((c) => !!c);
  }, [courses]);
  // The free course on offer comes from the catalogue (earliest stage first), so the box never points at a missing course.
  const freeCourse = useMemo(
    () => publishedCourses(courses).filter((c) => c.pricePaise === 0).sort((a, b) => a.stageId - b.stageId || a.title.localeCompare(b.title))[0],
    [courses],
  );
  const featuredBundles = useMemo(() => bundles.filter((b) => ["b01", "b04", "b06"].includes(b.id)), [bundles]);
  const upcoming = useMemo(
    () => sessions.filter((s) => s.status === "scheduled").sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 3),
    [sessions],
  );
  const nameOf = (id: string) => users.find((u) => u.id === id)?.fullName ?? "";
  const bundleValue = (courseIds: string[]) => courses.filter((c) => courseIds.includes(c.id)).reduce((sum, c) => sum + c.pricePaise, 0);

  return (
    <>
      <PageTitle>ShodhCoach</PageTitle>

      <section className="brand-band">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 md:grid-cols-5 md:py-16">
          <div className={freeCourse ? "md:col-span-3" : "md:col-span-5"}>
            <p className="inline-flex rounded-full bg-highlight px-3 py-1 text-xs font-bold tracking-wide text-highlight-fg uppercase">For research scholars in India</p>
            <h1 className="mt-3 text-4xl leading-tight font-bold text-white sm:text-5xl">{content.hero.title}</h1>
            <p className="mt-4 max-w-xl text-lg text-white/90">{content.hero.subtitle}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Button href="/roadmap" size="lg" variant="marigold">Find your stage</Button>
              <Button href="/courses" size="lg" variant="onDark">Browse courses</Button>
            </div>
            <form
              role="search"
              className="mt-6 flex max-w-md gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                router.push(q.trim() ? `/courses?q=${encodeURIComponent(q.trim())}` : "/courses");
              }}
            >
              <label htmlFor="hero-search" className="sr-only">Search courses</label>
              <input id="hero-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Try SPSS, literature review, viva" className="flex-1 rounded-md border border-white bg-white px-3 py-2 text-text" />
              <Button type="submit" variant="marigold">Search</Button>
            </form>
          </div>
          {freeCourse && (
          <div className="md:col-span-2">
            <div className="rounded-2xl bg-white p-5 text-text shadow-xl">
              <h2 className="font-display text-lg font-semibold">Free to start</h2>
              <p className="mt-1 text-sm font-medium">{freeCourse.title}</p>
              <p className="mt-1 text-sm text-muted">{freeCourse.subtitle}</p>
              <CoverArt hue={freeCourse.hue} label="Free course" className="mt-3" />
              <Button href={`/courses/${freeCourse.slug}`} className="mt-4" fullWidth>Start the free course</Button>
            </div>
          </div>
          )}
        </div>
      </section>

      {on("stages") && (
      <section className="mx-auto w-full max-w-6xl px-4 py-12" aria-labelledby="roadmap-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <SectionHeading id="roadmap-heading" icon="map" tone="teal" title="The PhD journey, stage by stage" size="lg" />
            <p className="mt-1 text-muted">Pick the stage you are in and see exactly which courses, sessions and resources fit.</p>
          </div>
          <Link href="/roadmap" className="font-medium text-accent-800 underline">See the full roadmap</Link>
        </div>
        <div className="mt-5"><StageStrip stages={stages} hrefFor={(s) => `/courses?stage=${s.id}`} /></div>
      </section>
      )}

      {on("featured") && (
      <section className="bg-surface" aria-labelledby="featured-heading">
        <div className="mx-auto max-w-6xl px-4 py-12">
          <div className="flex items-end justify-between gap-3">
            <SectionHeading id="featured-heading" icon="book" tone="marigold" title="Popular courses" size="lg" />
            <Link href="/courses" className="font-medium text-accent-800 underline">All courses</Link>
          </div>
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {featured.map((c) => (
              <CourseCard key={c.id} course={c} stageLabel={stages.find((s) => s.id === c.stageId)?.title} instructors={instructorsOf(c, users).map((u) => u.fullName).join(", ")} />
            ))}
          </div>
        </div>
      </section>
      )}

      {on("bundles") && (
      <section className="mx-auto w-full max-w-6xl px-4 py-12" aria-labelledby="bundles-heading">
        <div className="flex items-end justify-between gap-3">
          <div>
            <SectionHeading id="bundles-heading" icon="tag" tone="rose" title="Bundles and learning paths" size="lg" />
            <p className="mt-1 text-muted">Save money and follow a clear sequence.</p>
          </div>
          <Link href="/bundles" className="font-medium text-accent-800 underline">All bundles</Link>
        </div>
        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {featuredBundles.map((b) => <BundleCard key={b.id} bundle={b} courseCount={b.courseIds.length} valuePaise={bundleValue(b.courseIds)} />)}
        </div>
      </section>
      )}

      {on("live") && (
      <section className="bg-surface" aria-labelledby="live-heading">
        <div className="mx-auto max-w-6xl px-4 py-12">
          <div className="flex items-end justify-between gap-3">
            <div>
              <SectionHeading id="live-heading" icon="video" tone="teal" title="Upcoming live sessions" size="lg" />
              <p className="mt-1 text-muted">Webinars, clinics and office hours. Times shown in IST.</p>
            </div>
            <Link href="/live" className="font-medium text-accent-800 underline">All sessions</Link>
          </div>
          <div className="mt-6 grid gap-5 md:grid-cols-3">
            {upcoming.map((s) => (
              <SessionCard key={s.id} session={s} hosts={s.hostIds.map(nameOf).join(" and ")} action={<Button href={`/live/${s.slug}`} variant="secondary" size="sm">View session</Button>} />
            ))}
          </div>
        </div>
      </section>
      )}

      {on("why") && (
      <section className="mx-auto w-full max-w-6xl px-4 py-12" aria-labelledby="why-heading">
        <SectionHeading id="why-heading" icon="star" tone="marigold" title="Why scholars choose ShodhCoach" size="lg" />
        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {WHY.map((w, i) => (
            <div key={w.title} className="rounded-lg border border-neutral-200 bg-white p-5">
              <span className={`inline-flex size-10 items-center justify-center rounded-full ${ICON_TONES[i % ICON_TONES.length]}`}><Icon name={w.icon} /></span>
              <h3 className="mt-3 font-display text-lg font-semibold">{w.title}</h3>
              <p className="mt-1 text-sm text-muted">{w.text}</p>
            </div>
          ))}
        </div>
      </section>
      )}

      {on("teachers") && (
      <section className="bg-surface" aria-labelledby="teachers-heading">
        <div className="mx-auto max-w-6xl px-4 py-12">
          <div className="flex items-end justify-between gap-3">
            <SectionHeading id="teachers-heading" icon="users" tone="rose" title="Learn from experienced researchers" size="lg" />
            <Link href="/instructors" className="font-medium text-accent-800 underline">All instructors</Link>
          </div>
          <div className="mt-6 grid gap-5 md:grid-cols-3">
            {instructors.map((p) => (
              <Link key={p.userId} href={`/instructors/${p.userId}`} className="rounded-lg border border-neutral-200 bg-white p-5 hover:shadow-md">
                <span aria-hidden="true" className="inline-flex size-12 items-center justify-center rounded-full bg-accent-100 text-lg font-semibold text-accent-800">{nameOf(p.userId).replace("Dr. ", "").replace("Prof. ", "")[0]}</span>
                <h3 className="mt-3 font-display text-lg font-semibold">{nameOf(p.userId)}</h3>
                <p className="text-sm text-muted">{p.headline}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>
      )}

      {on("testimonials") && (
      <section className="mx-auto w-full max-w-6xl px-4 py-12" aria-labelledby="stories-heading">
        <SectionHeading id="stories-heading" icon="users" tone="teal" title="What scholars say" size="lg" />
        <div className="mt-6 grid gap-5 md:grid-cols-3">
          {testimonials.filter((t) => t.featured && t.consent).slice(0, 3).map((t) => (
            <figure key={t.id} className="rounded-lg border border-neutral-200 bg-white p-5">
              <Stars rating={5} />
              <blockquote className="mt-3 text-text">&ldquo;{t.quote}&rdquo;</blockquote>
              <figcaption className="mt-3 text-sm"><strong>{t.name}</strong><br /><span className="text-muted">{t.roleLine}</span></figcaption>
            </figure>
          ))}
        </div>
      </section>
      )}

      <section className="bg-accent-800 text-white" aria-labelledby="integrity-heading">
        <div className="mx-auto max-w-6xl px-4 py-12 text-center">
          <h2 id="integrity-heading" className="text-2xl font-semibold text-white sm:text-3xl">We teach. We never write it for you.</h2>
          <p className="mx-auto mt-3 max-w-2xl text-accent-100">
            ShodhCoach is the ethical alternative to &ldquo;PhD assistance&rdquo; services. Our courses, mentors and tools build your skills and review your work. They never write your thesis, paper or analysis on your behalf.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Button href="/legal/academic-integrity" variant="secondary">Read our integrity promise</Button>
            <Button href="/signup" variant="secondary">Create a free account</Button>
          </div>
        </div>
      </section>
    </>
  );
}

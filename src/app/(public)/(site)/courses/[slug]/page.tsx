"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { CourseCard, CourseCover, CourseRating, Stars } from "~/components/catalogue/Cards";
import { Icon, type IconName } from "~/components/layout/Icon";
import { IconTile, Panel, SectionHeading, type SectionTone } from "~/components/ui/Section";
import { NotFoundPage } from "~/components/layout/ErrorPages";
import { PageTitle } from "~/components/layout/PageTitle";
import { MockVideo } from "~/components/learning/MockVideo";
import { VideoPlayer } from "~/components/learning/VideoPlayer";
import { Accordion } from "~/components/ui/Accordion";
import { Button } from "~/components/ui/Button";
import { Countdown } from "~/components/ui/Countdown";
import { Modal } from "~/components/ui/Modal";
import { Price } from "~/components/ui/Price";
import { API_MODE } from "~/lib/api/mode";
import { loadStudio, useStudioLoaded } from "~/lib/api/client";
import { can } from "~/lib/permissions";
import { addToCart } from "~/lib/cart";
import { errorMessage } from "~/lib/services/base";
import { enrolFree } from "~/lib/services/orders";
import { toast } from "~/lib/toast";
import { formatDateTime, formatPaise } from "~/lib/format";
import { canEditCourse } from "~/lib/studio";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import {
  activeEnrolment, allLessons, courseBySlug, courseMinutes, formatDuration, instructorsOf, isOnSale, LEVEL_LABEL,
  originalPriceIfOnSale, ratingDistribution, TYPE_LABEL,
} from "~/lib/selectors";
import type { Lesson } from "~/lib/types";

const LESSON_LABEL: Record<Lesson["type"], string> = {
  video: "Video", text: "Reading", pdf: "PDF", file: "File", quiz: "Quiz", assignment: "Assignment", live: "Live session", link: "Link",
};

const initials = (name: string) => name.replace(/^(Dr|Prof|Mr|Ms|Mrs)\.?\s+/i, "").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

/** "Who it is for" and "Before you start": a small card with a coloured icon and a list. */
function InfoCard({ icon, tone, title, items }: { icon: IconName; tone: SectionTone; title: string; items: string[] }) {
  return (
    <Panel>
      <h3 className="flex items-center gap-2 text-lg font-semibold"><IconTile icon={icon} tone={tone} size="sm" />{title}</h3>
      <ul className="mt-3 grid gap-2">{items.map((a) => <li key={a} className="flex gap-2"><span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />{a}</li>)}</ul>
    </Panel>
  );
}

export default function CourseDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { user } = useCurrentUser();
  const course = useAppState((s) => courseBySlug(s, slug));
  const courses = useAppState((s) => s.courses);
  const bundles = useAppState((s) => s.bundles);
  const users = useAppState((s) => s.users);
  const profiles = useAppState((s) => s.instructors);
  const reviews = useAppState((s) => s.reviews);
  const enrolments = useAppState((s) => s.enrolments);
  const stages = useAppState((s) => s.stages);
  const [preview, setPreview] = useState<Lesson | null>(null);
  const [staffPreview, setStaffPreview] = useState(false);
  useEffect(() => { const t = setTimeout(() => setStaffPreview(new URLSearchParams(window.location.search).has("preview")), 0); return () => clearTimeout(t); }, []);
  // API mode: drafts and courses in review are not in the public catalogue; staff previewing them need the studio copy.
  const mayStudio = !!user && (can(user, "course.manage") || can(user, "course.manage_own"));
  const studioLoaded = useStudioLoaded();
  useEffect(() => { if (API_MODE && staffPreview && mayStudio && !studioLoaded) loadStudio().catch(() => {}); }, [staffPreview, mayStudio, studioLoaded]);

  const mine = useMemo(() => (course ? reviews.filter((r) => r.courseId === course.id && r.status === "visible") : []), [reviews, course]);
  const related = useMemo(
    () => (course ? courses.filter((c) => c.status === "published" && c.id !== course.id && (c.stageId === course.stageId || c.categoryId === course.categoryId)).slice(0, 3) : []),
    [courses, course],
  );

  const hidden = !course || course.status === "draft" || course.status === "in_review" || course.status === "archived" || course.status === "unlisted";
  const previewing = !!course && hidden && staffPreview && canEditCourse(user, course);
  if (API_MODE && staffPreview && mayStudio && !studioLoaded) return <p role="status" className="py-16 text-center text-muted">Loading the preview…</p>;
  if (!course || (hidden && !previewing && course.status !== "unlisted")) return <NotFoundPage />;

  const owned = activeEnrolment(enrolments, user?.id, course.id);
  const previews = allLessons(course).filter((l) => l.isPreview && l.type === "video");
  const lessons = allLessons(course);
  const teachers = instructorsOf(course, users);
  const stage = stages.find((s) => s.id === course.stageId);
  const inBundles = bundles.filter((b) => b.status === "published" && b.courseIds.includes(course.id));
  const dist = ratingDistribution(course.rating);
  const onSale = isOnSale(course);

  const buyNow = () => router.push(`/checkout?buy=course:${course.id}`);
  const enrolFreeNow = async () => {
    if (!user) return router.push(`/login?next=/courses/${course.slug}`);
    try { await enrolFree(course.id); router.push(`/learn/${course.slug}`); } catch (e) { toast.error(errorMessage(e)); }
  };

  return (
    <>
      <PageTitle>{course.title}</PageTitle>
      {previewing && <p role="status" className="mb-4 rounded-md bg-warning-50 p-3 text-sm"><strong>Preview.</strong> This course is {course.status.replace("_", " ")}, so learners cannot see it yet.</p>}
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted">
        <Link href="/courses" className="underline">Courses</Link> / {stage && <Link href={`/courses?stage=${stage.id}`} className="underline">{stage.title}</Link>}
      </nav>

      <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
        <div className="min-w-0">
          <header className="brand-band rounded-2xl p-5 shadow-md sm:p-7">
            {stage && <Link href={`/courses?stage=${stage.id}`} className="inline-flex min-h-8 items-center rounded-full bg-highlight px-3 text-xs font-bold tracking-wide text-highlight-fg uppercase hover:brightness-95">Stage {stage.id} · {stage.title}</Link>}
            <h1 className="mt-3 text-3xl leading-tight font-bold text-balance text-white sm:text-4xl">{course.title}</h1>
            {course.subtitle && <p className="mt-2 text-lg text-white/90">{course.subtitle}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
              <span className="rounded-full bg-white/15 px-3 py-1 text-white [&_.text-muted]:text-white/85"><CourseRating course={course} /></span>
              {course.enrolmentCount > 0 && <span className="rounded-full bg-white/15 px-3 py-1 text-white">{course.enrolmentCount.toLocaleString("en-IN")} {course.enrolmentCount === 1 ? "learner" : "learners"}</span>}
              <span className="rounded-full bg-white/15 px-3 py-1 font-medium text-white">{LEVEL_LABEL[course.level]}</span>
              <span className="rounded-full bg-white/15 px-3 py-1 font-medium text-white">{TYPE_LABEL[course.type]}</span>
              <span className="rounded-full bg-white/15 px-3 py-1 font-medium text-white">{course.language}</span>
            </div>
            {teachers.length > 0 && (
              <p className="mt-4 flex flex-wrap items-center gap-2 text-sm">
                <span aria-hidden="true" className="flex -space-x-2">{teachers.map((t) => <span key={t.id} className="inline-flex size-8 items-center justify-center rounded-full bg-highlight text-xs font-bold text-highlight-fg ring-2 ring-white/70">{initials(t.fullName)}</span>)}</span>
                <span className="text-white/85">Taught by</span>
                {teachers.map((t, i) => <span key={t.id}>{i > 0 && ", "}<Link href={`/instructors/${t.id}`} className="font-medium text-white underline">{t.fullName}</Link></span>)}
              </p>
            )}
          </header>

          <nav aria-label="On this page" className="sticky top-16 z-20 -mx-1 mt-4 flex gap-1 overflow-x-auto border-b border-neutral-200 bg-bg/95 px-1 py-2 backdrop-blur">
            {[["outcomes", "What you'll learn"], ["about", "About"], ["syllabus", "Syllabus"], ["teachers", teachers.length > 1 ? "Instructors" : "Instructor"], ...(course.faqs.length ? [["faqs", "Questions"]] : []), ["reviews", "Reviews"]].map(([id, label]) => (
              <a key={id} href={`#${id}`} className="inline-flex min-h-tap shrink-0 items-center rounded-full px-3 text-sm font-medium text-muted hover:bg-accent-50 hover:text-accent-800">{label}</a>
            ))}
          </nav>

          <section aria-labelledby="outcomes" className="mt-8 scroll-mt-32 rounded-2xl border border-accent-100 bg-accent-50 p-5 sm:p-6">
            <SectionHeading id="outcomes" icon="award" tone="teal" title="What you will learn" />
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {course.outcomes.map((o) => <li key={o} className="flex gap-3"><span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-accent text-accent-fg"><Icon name="check" className="size-4" /></span><span>{o}</span></li>)}
            </ul>
          </section>

          <section aria-labelledby="about" className="mt-12 scroll-mt-32">
            <SectionHeading id="about" icon="file" tone="marigold" title="About this course" />
            <p className="mt-4 max-w-prose leading-relaxed whitespace-pre-line">{course.description}</p>
            {(course.audience.length > 0 || course.prerequisites.length > 0) && (
              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                {course.audience.length > 0 && <InfoCard icon="users" tone="marigold" title="Who it is for" items={course.audience} />}
                {course.prerequisites.length > 0 && <InfoCard icon="check" tone="rose" title="Before you start" items={course.prerequisites} />}
              </div>
            )}
            {course.tools.length > 0 && (
              <div className="mt-5 flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">Tools covered:</span>
                {course.tools.map((t) => <span key={t} className="rounded-full border border-neutral-200 bg-white px-3 py-1">{t}</span>)}
              </div>
            )}
          </section>

          <section aria-labelledby="syllabus" className="mt-12 scroll-mt-32">
            <SectionHeading id="syllabus" icon="book" tone="teal" title="Syllabus" />
            <ul className="mt-4 flex flex-wrap gap-2 text-sm" aria-label="Course size">
              <li className="inline-flex items-center gap-2 rounded-full bg-accent-50 px-3 py-1.5 font-medium text-accent-800"><Icon name="book" className="size-4" />{course.sections.length} {course.sections.length === 1 ? "section" : "sections"}</li>
              <li className="inline-flex items-center gap-2 rounded-full bg-accent-50 px-3 py-1.5 font-medium text-accent-800"><Icon name="play" className="size-4" />{lessons.length} {lessons.length === 1 ? "lesson" : "lessons"}</li>
              <li className="inline-flex items-center gap-2 rounded-full bg-accent-50 px-3 py-1.5 font-medium text-accent-800"><Icon name="clock" className="size-4" />{formatDuration(courseMinutes(course))}</li>
            </ul>
            <Accordion
              className="mt-4 overflow-hidden rounded-2xl border border-neutral-200 bg-white"
              headingLevel={3}
              items={course.sections.map((sec, si) => ({
                id: sec.id,
                title: <span className="flex items-center gap-3"><span aria-hidden="true" className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-100 text-xs font-bold text-accent-800">{si + 1}</span><span>{sec.title} <span className="text-sm font-normal text-muted">({sec.lessons.length} {sec.lessons.length === 1 ? "lesson" : "lessons"})</span></span></span>,
                content: (
                  <ul className="divide-y divide-neutral-200">
                    {sec.lessons.map((l) => (
                      <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <span>{l.title} <span className="text-sm text-muted">· {LESSON_LABEL[l.type]}{l.durationMin ? ` · ${l.durationMin} min` : ""}</span></span>
                        {l.isPreview && l.type === "video" ? (
                          <Button size="sm" variant="secondary" onClick={() => setPreview(l)}>Preview<span className="sr-only">: {l.title}</span></Button>
                        ) : (
                          <Icon name="lock" className="size-4 text-muted" />
                        )}
                      </li>
                    ))}
                  </ul>
                ),
              }))}
            />
          </section>

          <section aria-labelledby="teachers" className="mt-12 scroll-mt-32">
            <SectionHeading id="teachers" icon="user" tone="rose" title={teachers.length > 1 ? "Instructors" : "Instructor"} />
            <ul className="mt-4 grid gap-4 sm:grid-cols-2">
              {teachers.map((t) => {
                const p = profiles.find((x) => x.userId === t.id);
                return (
                  <li key={t.id} className="flex gap-4 rounded-2xl border border-neutral-200 bg-white p-5">
                    <span aria-hidden="true" className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-accent text-base font-bold text-accent-fg">{initials(t.fullName)}</span>
                    <div className="min-w-0">
                      <Link href={`/instructors/${t.id}`} className="font-display text-lg font-semibold underline">{t.fullName}</Link>
                      {p?.headline && <p className="text-sm text-muted">{p.headline}</p>}
                      {p?.bio && <p className="mt-2 line-clamp-3 text-sm">{p.bio}</p>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          {course.faqs.length > 0 && (
            <section aria-labelledby="faqs" className="mt-12 scroll-mt-32">
              <SectionHeading id="faqs" icon="help" tone="marigold" title="Questions about this course" />
              <Accordion className="mt-4 overflow-hidden rounded-2xl border border-neutral-200 bg-white" headingLevel={3} items={course.faqs.map((f, i) => ({ id: `f${i}`, title: f.q, content: <p>{f.a}</p> }))} />
            </section>
          )}

          <section aria-labelledby="reviews" className="mt-12 scroll-mt-32">
            <SectionHeading id="reviews" icon="star" tone="teal" title="Reviews" />
            {course.ratingCount === 0 ? <p className="mt-4 rounded-2xl border border-dashed border-neutral-300 bg-surface p-6 text-center text-muted">No reviews yet. Learners can review the course once they have started it.</p> : <div className="mt-4 grid gap-6 rounded-2xl border border-neutral-200 bg-white p-5 sm:grid-cols-[10rem_1fr]">
              <div>
                <p className="text-4xl font-semibold">{course.rating.toFixed(1)}</p>
                <Stars rating={course.rating} />
                <p className="text-sm text-muted">{course.ratingCount} ratings</p>
              </div>
              <ul className="grid gap-1" aria-label="Rating distribution">
                {dist.map((pct, i) => (
                  <li key={i} className="flex items-center gap-2 text-sm">
                    <span className="w-14">{5 - i} stars</span>
                    <span className="h-2 flex-1 overflow-hidden rounded bg-neutral-200"><span className="block h-full bg-highlight" style={{ width: `${pct}%` }} /></span>
                    <span className="w-10 text-right text-muted">{pct}%</span>
                  </li>
                ))}
              </ul>
            </div>}
            <ul className="mt-4 grid gap-4">
              {mine.length === 0 && course.ratingCount > 0 && <li className="text-muted">No written reviews yet.</li>}
              {mine.map((r) => (
                <li key={r.id} className="rounded-2xl border border-neutral-200 bg-white p-5">
                  <div className="flex flex-wrap items-center gap-2"><Stars rating={r.rating} /><span className="font-medium">{r.authorName}</span><span className="text-sm text-muted">{formatDateTime(r.createdAt, "date")}</span></div>
                  <p className="mt-2">{r.text}</p>
                  {r.reply && <p className="mt-3 border-l-4 border-accent-200 pl-3 text-sm"><span className="font-medium">Reply from {r.reply.by}:</span> {r.reply.text}</p>}
                </li>
              ))}
            </ul>
          </section>

          {related.length > 0 && (
            <section aria-labelledby="related" className="mt-14 border-t border-neutral-200 pt-10">
              <h2 id="related" className="mb-4 text-2xl font-bold">You may also like</h2>
              <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {related.map((c) => <li key={c.id} className="flex"><div className="flex w-full"><CourseCard course={c} instructors={instructorsOf(c, users).map((u) => u.fullName).join(", ")} /></div></li>)}
              </ul>
            </section>
          )}
        </div>

        <aside className="lg:sticky lg:top-20 lg:self-start" aria-label="Buy this course">
          <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
            <CourseCover course={course} stageLabel={stage?.title} />
            <div className="mt-4 text-2xl"><Price paise={course.pricePaise} originalPaise={originalPriceIfOnSale(course)} /></div>
            <p className="text-xs text-muted">Includes GST</p>
            {onSale && course.saleEndsAt && <p className="mt-1 text-sm font-medium text-danger"><Countdown endsAt={course.saleEndsAt} prefix="Sale ends in" /></p>}
            <div className="mt-4 grid gap-2">
              {owned ? (
                <Button href={`/learn/${course.slug}`} fullWidth>Go to course</Button>
              ) : course.pricePaise === 0 ? (
                <Button fullWidth onClick={() => void enrolFreeNow()}>Enrol for free</Button>
              ) : (
                <>
                  <Button fullWidth onClick={buyNow}>Buy now</Button>
                  <Button fullWidth variant="secondary" onClick={() => addToCart({ type: "course", id: course.id })}>Add to cart</Button>
                </>
              )}
            </div>
            <ul className="mt-4 grid gap-2 text-sm">
              <li className="flex gap-2"><Icon name="clock" className="size-4 shrink-0" />{formatDuration(courseMinutes(course))} of content</li>
              <li className="flex gap-2"><Icon name="calendar" className="size-4 shrink-0" />{course.accessDays ? `${course.accessDays} days of access` : "Lifetime access"}</li>
              <li className="flex gap-2"><Icon name="award" className="size-4 shrink-0" />Certificate on completion</li>
              {course.cohort && <li className="flex gap-2"><Icon name="users" className="size-4 shrink-0" />Starts {formatDateTime(course.cohort.startsAt, "date")}, {course.cohort.seatsLeft} of {course.cohort.seats} seats left</li>}
            </ul>
            <p className="mt-3 text-xs text-muted">7-day refund window under our <Link href="/legal/refund" className="underline">refund policy</Link>.</p>
          </div>
          {inBundles.length > 0 && (
            <div className="mt-4 rounded-xl border border-neutral-200 bg-white p-4">
              <h2 className="font-semibold">Included in</h2>
              <ul className="mt-2 grid gap-1">{inBundles.map((b) => <li key={b.id}><Link href={`/bundles/${b.slug}`} className="underline">{b.title}</Link></li>)}</ul>
            </div>
          )}
        </aside>
      </div>

      <Modal size="xl" open={!!preview} onClose={() => setPreview(null)} title={preview?.title ?? ""} description={<span className="inline-flex flex-wrap items-center gap-2"><span className="rounded-full bg-highlight px-2.5 py-0.5 text-xs font-bold text-highlight-fg">Free preview</span><span>{course.title}</span></span>}>
        {preview && (
          <div className="grid gap-5">
            {preview.type === "video" ? <VideoPlayer key={preview.id} autoLoad demoId={preview.youtubeId} source={{ kind: "lesson", id: preview.id }} title={preview.title} durationSec={Math.max(60, preview.durationMin * 60)} hue={course.hue} fallback={<CourseCover course={course} stageLabel={stage?.title} className="rounded-xl" />} className="overflow-hidden rounded-xl shadow-lg" /> : <MockVideo title={preview.title} durationSec={Math.max(60, preview.durationMin * 60)} hue={course.hue} />}
            <div className="flex flex-col gap-4 rounded-2xl bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
              {previews.length > 1 ? (
                <div className="min-w-0">
                  <p className="text-sm font-semibold">More free previews</p>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {previews.filter((l) => l.id !== preview.id).map((l) => (
                      <li key={l.id}><button type="button" onClick={() => setPreview(l)} className="inline-flex min-h-tap items-center gap-2 rounded-full border border-neutral-200 bg-white px-3 text-sm font-medium hover:border-accent-200 hover:bg-accent-50"><Icon name="play" className="size-4 text-accent" />{l.title}<span className="text-muted">· {l.durationMin} min</span></button></li>
                    ))}
                  </ul>
                </div>
              ) : <p className="text-sm text-muted">Like what you see? The full course has {lessons.length} lessons.</p>}
              <div className="flex shrink-0 flex-wrap gap-2">
                {owned ? <Button href={`/learn/${course.slug}`}>Go to course</Button> : course.pricePaise === 0 ? <Button onClick={() => void enrolFreeNow()}>Enrol for free</Button> : <Button onClick={buyNow}>Buy now · {formatPaise(course.pricePaise)}</Button>}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

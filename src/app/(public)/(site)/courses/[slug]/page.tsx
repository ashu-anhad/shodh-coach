"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { CourseCard, CourseCover, CourseRating, Stars } from "~/components/catalogue/Cards";
import { Icon } from "~/components/layout/Icon";
import { NotFoundPage } from "~/components/layout/ErrorPages";
import { PageTitle } from "~/components/layout/PageTitle";
import { MockVideo } from "~/components/learning/MockVideo";
import { VideoPlayer } from "~/components/learning/VideoPlayer";
import { Accordion } from "~/components/ui/Accordion";
import { Badge } from "~/components/ui/Card";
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
import { formatDateTime } from "~/lib/format";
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
          <h1 className="text-3xl font-semibold sm:text-4xl">{course.title}</h1>
          <p className="mt-2 text-lg text-muted">{course.subtitle}</p>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <CourseRating course={course} />
            {course.enrolmentCount > 0 && <span>{course.enrolmentCount.toLocaleString("en-IN")} learners</span>}
            <Badge>{LEVEL_LABEL[course.level]}</Badge>
            <Badge>{TYPE_LABEL[course.type]}</Badge>
            <span>{course.language}</span>
          </div>
          <p className="mt-2 text-sm text-muted">Taught by {teachers.map((t, i) => <span key={t.id}>{i > 0 && ", "}<Link href={`/instructors/${t.id}`} className="underline">{t.fullName}</Link></span>)}</p>

          <section aria-labelledby="outcomes" className="mt-8 rounded-lg border border-neutral-200 bg-white p-5">
            <h2 id="outcomes" className="text-xl font-semibold">What you will learn</h2>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {course.outcomes.map((o) => <li key={o} className="flex gap-2"><Icon name="check" className="mt-0.5 size-5 shrink-0 text-success" />{o}</li>)}
            </ul>
          </section>

          <section aria-labelledby="about" className="mt-8">
            <h2 id="about" className="text-xl font-semibold">About this course</h2>
            <p className="mt-2 whitespace-pre-line">{course.description}</p>
            {course.audience.length > 0 && <><h3 className="mt-4 font-semibold">Who it is for</h3><ul className="mt-1 list-disc pl-5">{course.audience.map((a) => <li key={a}>{a}</li>)}</ul></>}
            {course.prerequisites.length > 0 && <><h3 className="mt-4 font-semibold">Before you start</h3><ul className="mt-1 list-disc pl-5">{course.prerequisites.map((a) => <li key={a}>{a}</li>)}</ul></>}
            {course.tools.length > 0 && <p className="mt-4 text-sm text-muted">Tools: {course.tools.join(", ")}</p>}
          </section>

          <section aria-labelledby="syllabus" className="mt-8">
            <h2 id="syllabus" className="text-xl font-semibold">Syllabus</h2>
            <p className="mt-1 text-sm text-muted">{course.sections.length} sections, {lessons.length} lessons, {formatDuration(courseMinutes(course))}</p>
            <Accordion
              className="mt-3"
              headingLevel={3}
              items={course.sections.map((sec) => ({
                id: sec.id,
                title: <span>{sec.title} <span className="text-sm font-normal text-muted">({sec.lessons.length} {sec.lessons.length === 1 ? "lesson" : "lessons"})</span></span>,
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

          <section aria-labelledby="teachers" className="mt-8">
            <h2 id="teachers" className="text-xl font-semibold">{teachers.length > 1 ? "Instructors" : "Instructor"}</h2>
            <ul className="mt-3 grid gap-4 sm:grid-cols-2">
              {teachers.map((t) => {
                const p = profiles.find((x) => x.userId === t.id);
                return (
                  <li key={t.id} className="rounded-lg border border-neutral-200 bg-white p-4">
                    <Link href={`/instructors/${t.id}`} className="font-semibold underline">{t.fullName}</Link>
                    <p className="text-sm text-muted">{p?.headline}</p>
                    <p className="mt-2 line-clamp-3 text-sm">{p?.bio}</p>
                  </li>
                );
              })}
            </ul>
          </section>

          {course.faqs.length > 0 && (
            <section aria-labelledby="faqs" className="mt-8">
              <h2 id="faqs" className="mb-3 text-xl font-semibold">Questions about this course</h2>
              <Accordion headingLevel={3} items={course.faqs.map((f, i) => ({ id: `f${i}`, title: f.q, content: <p>{f.a}</p> }))} />
            </section>
          )}

          <section aria-labelledby="reviews" className="mt-8">
            <h2 id="reviews" className="text-xl font-semibold">Reviews</h2>
            {course.ratingCount === 0 ? <p className="mt-3 text-muted">No reviews yet. Learners can review the course once they have started it.</p> : <div className="mt-3 grid gap-6 sm:grid-cols-[10rem_1fr]">
              <div>
                <p className="text-4xl font-semibold">{course.rating.toFixed(1)}</p>
                <Stars rating={course.rating} />
                <p className="text-sm text-muted">{course.ratingCount} ratings</p>
              </div>
              <ul className="grid gap-1" aria-label="Rating distribution">
                {dist.map((pct, i) => (
                  <li key={i} className="flex items-center gap-2 text-sm">
                    <span className="w-14">{5 - i} stars</span>
                    <span className="h-2 flex-1 overflow-hidden rounded bg-neutral-200"><span className="block h-full bg-warning" style={{ width: `${pct}%` }} /></span>
                    <span className="w-10 text-right text-muted">{pct}%</span>
                  </li>
                ))}
              </ul>
            </div>}
            <ul className="mt-4 grid gap-4">
              {mine.length === 0 && course.ratingCount > 0 && <li className="text-muted">No written reviews yet.</li>}
              {mine.map((r) => (
                <li key={r.id} className="rounded-lg border border-neutral-200 bg-white p-4">
                  <div className="flex flex-wrap items-center gap-2"><Stars rating={r.rating} /><span className="font-medium">{r.authorName}</span><span className="text-sm text-muted">{formatDateTime(r.createdAt, "date")}</span></div>
                  <p className="mt-2">{r.text}</p>
                  {r.reply && <p className="mt-3 border-l-4 border-accent-200 pl-3 text-sm"><span className="font-medium">Reply from {r.reply.by}:</span> {r.reply.text}</p>}
                </li>
              ))}
            </ul>
          </section>

          {related.length > 0 && (
            <section aria-labelledby="related" className="mt-10">
              <h2 id="related" className="mb-3 text-xl font-semibold">You may also like</h2>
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

      <Modal open={!!preview} onClose={() => setPreview(null)} title={preview?.title ?? ""} description="Free preview">
        {preview && (preview.type === "video" ? <VideoPlayer autoLoad demoId={preview.youtubeId} source={{ kind: "lesson", id: preview.id }} title={preview.title} durationSec={Math.max(60, preview.durationMin * 60)} hue={course.hue} fallback={<CourseCover course={course} stageLabel={stage?.title} className="rounded-lg" />} /> : <MockVideo title={preview.title} durationSec={Math.max(60, preview.durationMin * 60)} hue={course.hue} />)}
      </Modal>
    </>
  );
}

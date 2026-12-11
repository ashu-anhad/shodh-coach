import Link from "next/link";
import type { ReactNode } from "react";

import { Icon, type IconName } from "~/components/layout/Icon";
import { Badge, Pill } from "~/components/ui/Card";
import { Price } from "~/components/ui/Price";
import { cn } from "~/lib/cn";
import { formatDateTime } from "~/lib/format";
import { formatDuration, LEVEL_LABEL, originalPriceIfOnSale, SESSION_TYPE_LABEL, TYPE_LABEL } from "~/lib/selectors";
import type { Bundle, Course, LiveSession } from "~/lib/types";

/** The icon drawn on a course's cover, by category. */
export const CATEGORY_ICON: Record<string, IconName> = {
  "cat-start": "map", "cat-lit": "search", "cat-design": "file", "cat-data": "chart", "cat-write": "edit", "cat-thesis": "award",
};

/**
 * Generated cover art (no image uploads): a gradient in the course's own colour, a contour-line pattern, an icon, and
 * with `title` the kicker, title and wordmark laid out like a thumbnail. Text sizes follow the cover's width (container
 * queries), so the same cover works on a card, the course page and the studio preview. Decorative: the page states the
 * title in text, so the cover is hidden from screen readers.
 */
export function CoverArt({ hue, label, title, icon, className }: { hue: number; label?: string; title?: string; icon?: IconName; className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("@container relative flex aspect-video flex-col justify-end overflow-hidden rounded-md p-3 text-white", title && "@xs:p-4 @md:p-6", className)}
      style={{ background: `radial-gradient(120% 90% at 100% 0%, hsl(${hue} 60% 46% / 0.85), transparent 60%), linear-gradient(145deg, hsl(${hue} 55% 18%), hsl(${(hue + 28) % 360} 48% 32%))` }}
    >
      <svg className="absolute inset-0 size-full opacity-25" viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" fill="none" stroke="white" strokeWidth="0.8">
        {[0, 1, 2, 3, 4, 5].map((i) => <ellipse key={i} cx="268" cy="34" rx={28 + i * 26} ry={18 + i * 19} transform={`rotate(${-18 + (hue % 7)} 268 34)`} />)}
        <path d="M0 150 C 60 128, 110 168, 170 146 S 270 120, 320 138" strokeOpacity="0.7" />
      </svg>
      {icon && (
        <span className="absolute top-3 right-3 flex size-9 items-center justify-center rounded-full bg-white/15 ring-1 ring-white/25 backdrop-blur-sm @xs:size-11 @md:top-5 @md:right-5 @md:size-14">
          <Icon name={icon} className="size-5 @xs:size-6 @md:size-7" />
        </span>
      )}
      {title && <span className="absolute top-3 left-3 font-sans text-[0.65rem] font-semibold tracking-[0.18em] uppercase opacity-80 @md:top-5 @md:left-6 @md:text-xs">ShodhCoach</span>}
      {!title && (
        <>
          <span className="absolute -top-8 -right-8 size-32 rounded-full bg-white/10" />
          <span className="absolute right-6 bottom-2 size-16 rounded-full bg-white/10" />
        </>
      )}
      {label && <span className={cn("relative text-xs font-semibold tracking-wide uppercase opacity-90", title && "mb-1 text-[0.65rem] @md:text-xs")}>{label}</span>}
      {title && <span className="relative line-clamp-3 max-w-[92%] font-display text-base leading-tight font-semibold text-balance drop-shadow-sm @xs:text-lg @sm:text-xl @md:text-2xl">{title}</span>}
    </div>
  );
}

/** A course's cover: its colour, category icon, stage and title. */
export function CourseCover({ course, stageLabel, className }: { course: Pick<Course, "hue" | "title" | "categoryId">; stageLabel?: string; className?: string }) {
  return <CoverArt hue={course.hue} label={stageLabel} title={course.title} icon={CATEGORY_ICON[course.categoryId] ?? "book"} className={className} />;
}

/** "No ratings yet" instead of 0.0 stars, so a new course does not look badly rated. */
export function CourseRating({ course }: { course: Pick<Course, "rating" | "ratingCount" | "enrolmentCount"> }) {
  if (course.ratingCount === 0) return <span className="inline-flex items-center rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-bold text-rose-800">New course</span>;
  return <Stars rating={course.rating} count={course.ratingCount} />;
}

export function Stars({ rating, count }: { rating: number; count?: number }) {
  return (
    <span className="inline-flex items-center gap-1 text-sm">
      <Icon name="star" className="size-4 fill-highlight text-warning" />
      <span className="font-semibold">{rating.toFixed(1)}</span>
      {count !== undefined && <span className="text-muted">({count})</span>}
    </span>
  );
}

export function CourseCard({ course, instructors, stageLabel, footer }: { course: Course; instructors: string; stageLabel?: string; footer?: ReactNode }) {
  const minutes = course.sections.flatMap((s) => s.lessons).reduce((sum, l) => sum + l.durationMin, 0);
  return (
    <article className="group flex flex-col overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-sm transition-shadow hover:shadow-md">
      <Link href={`/courses/${course.slug}`} className="flex flex-1 flex-col p-3 focus-visible:rounded-lg">
        <CourseCover course={course} stageLabel={stageLabel} />
        <div className="mt-3 flex flex-wrap gap-1.5">
          {course.badges.includes("bestseller") && <Badge tone="warning">Bestseller</Badge>}
          {course.badges.includes("new") && <Badge tone="accent">New</Badge>}
          {course.badges.includes("live") && <Badge tone="success">Live</Badge>}
          <Badge>{LEVEL_LABEL[course.level]}</Badge>
        </div>
        <h3 className="mt-2 line-clamp-2 font-display text-lg leading-snug font-semibold group-hover:text-accent-800">{course.title}</h3>
        <p className="mt-1 line-clamp-1 text-sm text-muted">{instructors}</p>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
          <CourseRating course={course} />
          {course.enrolmentCount > 0 && <span>{course.enrolmentCount.toLocaleString("en-IN")} learners</span>}
          <span>{formatDuration(minutes)}</span>
        </div>
        <div className="mt-auto pt-3 text-lg">
          <Price paise={course.pricePaise} originalPaise={originalPriceIfOnSale(course)} />
        </div>
      </Link>
      {footer && <div className="border-t border-neutral-200 p-3">{footer}</div>}
    </article>
  );
}

export function BundleCard({ bundle, courseCount, valuePaise }: { bundle: Bundle; courseCount: number; valuePaise: number }) {
  const savings = Math.max(0, valuePaise - bundle.pricePaise);
  return (
    <article className="group flex flex-col overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-sm transition-shadow hover:shadow-md">
      <Link href={`/bundles/${bundle.slug}`} className="flex flex-1 flex-col p-3 focus-visible:rounded-lg">
        <CoverArt hue={bundle.hue} label={bundle.isLearningPath ? "Learning path" : "Bundle"} title={bundle.title} icon={bundle.isLearningPath ? "map" : "book"} />
        <h3 className="mt-3 font-display text-lg font-semibold group-hover:text-accent-800">{bundle.title}</h3>
        <p className="mt-1 text-sm text-muted">{bundle.subtitle}</p>
        <p className="mt-2 text-sm text-muted">{courseCount} courses{bundle.extras.length ? ` + ${bundle.extras.join(", ")}` : ""}</p>
        <div className="mt-auto flex flex-wrap items-baseline justify-between gap-2 pt-3">
          <Price paise={bundle.pricePaise} originalPaise={valuePaise} className="text-lg" />
          {savings > 0 && <Badge tone="success">Save {Math.round((savings / valuePaise) * 100)}%</Badge>}
        </div>
      </Link>
    </article>
  );
}

export function SessionCard({ session, hosts, action, registered }: { session: LiveSession; hosts: string; action?: ReactNode; registered?: boolean }) {
  const seatsLeft = session.capacity ? Math.max(0, session.capacity - session.registered) : null;
  const access = { public: "Free for everyone", registered: "Free for members", course: "Included in a course", paid: "Paid" }[session.access];
  return (
    <article className="flex flex-col rounded-lg border border-neutral-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-1.5">
        <Pill tone="accent">{SESSION_TYPE_LABEL[session.type]}</Pill>
        <Badge tone={session.access === "paid" ? "warning" : "success"}>{access}</Badge>
        {registered && <Badge tone="accent">Registered</Badge>}
      </div>
      <h3 className="mt-3 font-display text-lg font-semibold">
        <Link href={`/live/${session.slug}`} className="hover:text-accent-800">{session.title}</Link>
      </h3>
      <p className="mt-1 text-sm text-muted">With {hosts}</p>
      <p className="mt-2 inline-flex items-center gap-2 text-sm">
        <Icon name="calendar" className="size-4" /> {formatDateTime(session.startsAt)}
      </p>
      <p className="mt-1 inline-flex items-center gap-2 text-sm text-muted">
        <Icon name="clock" className="size-4" /> {session.durationMin} min
        {seatsLeft !== null && <span>· {seatsLeft === 0 ? "Full (waitlist)" : `${seatsLeft} seats left`}</span>}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </article>
  );
}

export { TYPE_LABEL };

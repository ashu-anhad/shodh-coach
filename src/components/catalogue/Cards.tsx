import Link from "next/link";
import type { ReactNode } from "react";

import { Icon } from "~/components/layout/Icon";
import { Badge, Pill } from "~/components/ui/Card";
import { Price } from "~/components/ui/Price";
import { cn } from "~/lib/cn";
import { formatDateTime } from "~/lib/format";
import { formatDuration, LEVEL_LABEL, originalPriceIfOnSale, SESSION_TYPE_LABEL, TYPE_LABEL } from "~/lib/selectors";
import type { Bundle, Course, LiveSession } from "~/lib/types";

/** Generated cover art: the prototype has no image uploads, so each course gets a colour from its `hue`. */
export function CoverArt({ hue, label, className }: { hue: number; label?: string; className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("relative flex aspect-video items-end overflow-hidden rounded-md p-3 text-white", className)}
      style={{ background: `linear-gradient(135deg, hsl(${hue} 55% 24%), hsl(${(hue + 40) % 360} 60% 36%))` }}
    >
      <span className="absolute -top-8 -right-8 size-32 rounded-full bg-white/10" />
      <span className="absolute right-6 bottom-2 size-16 rounded-full bg-white/10" />
      {label && <span className="relative text-xs font-semibold tracking-wide uppercase opacity-90">{label}</span>}
    </div>
  );
}

export function Stars({ rating, count }: { rating: number; count?: number }) {
  return (
    <span className="inline-flex items-center gap-1 text-sm">
      <Icon name="star" className="size-4 fill-warning text-warning" />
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
        <CoverArt hue={course.hue} label={stageLabel} />
        <div className="mt-3 flex flex-wrap gap-1.5">
          {course.badges.includes("bestseller") && <Badge tone="warning">Bestseller</Badge>}
          {course.badges.includes("new") && <Badge tone="accent">New</Badge>}
          {course.badges.includes("live") && <Badge tone="success">Live</Badge>}
          <Badge>{LEVEL_LABEL[course.level]}</Badge>
        </div>
        <h3 className="mt-2 line-clamp-2 font-display text-lg leading-snug font-semibold group-hover:text-accent-800">{course.title}</h3>
        <p className="mt-1 line-clamp-1 text-sm text-muted">{instructors}</p>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
          <Stars rating={course.rating} count={course.ratingCount} />
          <span>{course.enrolmentCount.toLocaleString("en-IN")} learners</span>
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
        <CoverArt hue={bundle.hue} label={bundle.isLearningPath ? "Learning path" : "Bundle"} />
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

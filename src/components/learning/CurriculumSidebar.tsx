import Link from "next/link";

import { Icon, type IconName } from "~/components/layout/Icon";
import { cn } from "~/lib/cn";
import type { Course, Lesson } from "~/lib/types";

const TYPE_ICON: Record<Lesson["type"], IconName> = { video: "play", text: "book", pdf: "file", file: "download", quiz: "help", assignment: "edit", live: "video", link: "external" };

/** Course outline for the player: status, type and lock state for every lesson (FR-CRS-02). */
export function CurriculumSidebar({
  course, currentId, completed, locked, onNavigate,
}: { course: Course; currentId: string; completed: Set<string>; locked: Set<string>; onNavigate?: () => void }) {
  return (
    <nav aria-label="Course content">
      <ol className="grid gap-4">
        {course.sections.map((sec) => (
          <li key={sec.id}>
            <h3 className="mb-1 text-sm font-semibold">{sec.title}</h3>
            <ul>
              {sec.lessons.map((l) => {
                const isCurrent = l.id === currentId;
                const isLocked = locked.has(l.id);
                const done = completed.has(l.id);
                const inner = (
                  <>
                    <span aria-hidden="true" className={cn("inline-flex size-5 shrink-0 items-center justify-center rounded-full border", done ? "border-success bg-success text-white" : "border-neutral-400")}>
                      {done ? <Icon name="check" className="size-3.5" /> : isLocked ? <Icon name="lock" className="size-3" /> : null}
                    </span>
                    <span className="min-w-0 flex-1">{l.title}</span>
                    <Icon name={TYPE_ICON[l.type]} className="size-4 shrink-0 text-muted" />
                    <span className="sr-only">{done ? "Completed. " : ""}{isLocked ? "Locked. " : ""}{l.type}</span>
                  </>
                );
                const cls = cn("flex min-h-tap items-center gap-2 rounded-md px-2 py-1 text-sm", isCurrent ? "bg-accent-100 font-medium text-accent-800" : "hover:bg-neutral-100", isLocked && "text-muted");
                return (
                  <li key={l.id}>
                    <Link href={`/learn/${course.slug}/${l.id}`} aria-current={isCurrent ? "page" : undefined} className={cls} onClick={onNavigate}>{inner}</Link>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ol>
    </nav>
  );
}

import Link from "next/link";

import { cn } from "~/lib/cn";
import type { PhdStage } from "~/lib/types";

/** The eight PhD stages as a row of links; the current stage is highlighted. */
export function StageStrip({ stages, current, hrefFor }: { stages: PhdStage[]; current?: number; hrefFor: (stage: PhdStage) => string }) {
  return (
    <ol className="flex flex-wrap gap-2" aria-label="PhD stages">
      {stages.map((s) => (
        <li key={s.id}>
          <Link
            href={hrefFor(s)}
            aria-current={current === s.id ? "step" : undefined}
            className={cn(
              "inline-flex min-h-tap items-center gap-2 rounded-full border px-3 text-sm font-medium",
              current === s.id ? "border-accent bg-accent text-accent-fg" : "border-neutral-300 bg-white text-text hover:bg-neutral-100",
            )}
          >
            <span className={cn("inline-flex size-6 items-center justify-center rounded-full text-xs", current === s.id ? "bg-white font-semibold text-accent-800" : "bg-accent-100 text-accent-800")}>{s.id}</span>
            {s.title}
          </Link>
        </li>
      ))}
    </ol>
  );
}

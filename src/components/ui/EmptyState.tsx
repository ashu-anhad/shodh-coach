import type { ReactNode } from "react";

import type { IconName } from "~/components/layout/Icon";
import { cn } from "~/lib/cn";
import { IconTile } from "./Section";

export function EmptyState({
  title,
  description,
  action,
  icon = "info",
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  icon?: IconName;
  className?: string;
}) {
  return (
    <div className={cn("rounded-2xl border border-dashed border-neutral-300 bg-surface px-6 py-10 text-center", className)}>
      <IconTile icon={icon} tone="marigold" size="lg" className="mx-auto mb-3" />
      <p className="font-display text-xl font-bold text-text">{title}</p>
      {description && <p className="mx-auto mt-2 max-w-md text-muted">{description}</p>}
      {action && <div className="mt-6 flex justify-center">{action}</div>}
    </div>
  );
}

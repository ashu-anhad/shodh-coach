import { cn } from "~/lib/cn";
import { formatPaise } from "~/lib/format";

/** A price in paise as `₹1,499`, with the original price struck through when discounted. */
export function Price({
  paise,
  originalPaise,
  freeLabel = "Free",
  className,
}: {
  paise: number;
  originalPaise?: number | null;
  freeLabel?: string;
  className?: string;
}) {
  const discounted = originalPaise != null && originalPaise > paise;
  return (
    <span className={cn("inline-flex flex-wrap items-baseline gap-2", className)}>
      <span className="font-semibold">{paise === 0 ? freeLabel : formatPaise(paise)}</span>
      {discounted && (
        <s className="text-sm text-muted">
          <span className="sr-only">Original price </span>
          {formatPaise(originalPaise)}
        </s>
      )}
    </span>
  );
}

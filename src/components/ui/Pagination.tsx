import { cn } from "~/lib/cn";

/** Page numbers to show: first, last, current ±1, with gaps as `null`. */
export function pageWindow(page: number, pages: number): (number | null)[] {
  const wanted = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages));
  const sorted = [...wanted].sort((a, b) => a - b);
  const result: (number | null)[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) result.push(null);
    result.push(p);
  });
  return result;
}

const itemClasses = "inline-flex min-h-tap min-w-tap items-center justify-center rounded-md px-3 text-sm font-medium";

/** Pagination for list endpoints (`{items, total, page, page_size}`). */
export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  label = "Pagination",
  className,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  label?: string;
  className?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav aria-label={label} className={className}>
      <ul className="flex flex-wrap items-center gap-1">
        <li>
          <button
            type="button"
            className={cn(itemClasses, "text-accent-800 hover:bg-accent-50 disabled:text-neutral-500 disabled:hover:bg-transparent")}
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            Previous
          </button>
        </li>
        {pageWindow(page, pages).map((p, i) =>
          p === null ? (
            <li key={`gap-${i}`} aria-hidden="true" className="px-1 text-muted">
              …
            </li>
          ) : (
            <li key={p}>
              <button
                type="button"
                aria-current={p === page ? "page" : undefined}
                aria-label={`Page ${p}`}
                className={cn(itemClasses, p === page ? "bg-accent text-accent-fg" : "text-text hover:bg-neutral-100")}
                onClick={() => onPageChange(p)}
              >
                {p}
              </button>
            </li>
          ),
        )}
        <li>
          <button
            type="button"
            className={cn(itemClasses, "text-accent-800 hover:bg-accent-50 disabled:text-neutral-500 disabled:hover:bg-transparent")}
            disabled={page >= pages}
            onClick={() => onPageChange(page + 1)}
          >
            Next
          </button>
        </li>
      </ul>
    </nav>
  );
}

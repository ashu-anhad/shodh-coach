import type { ReactNode } from "react";

import { cn } from "~/lib/cn";

export interface Column<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  /** Right-align numbers and money. */
  align?: "left" | "right";
  className?: string;
}

/**
 * Data table. From 640px it is a normal table; below that each row stacks into a card with
 * header/value pairs so nothing scrolls sideways at 360px.
 */
export function Table<T>({
  columns,
  rows,
  rowKey,
  caption,
  empty,
  className,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  /** Accessible caption (visually hidden). */
  caption: string;
  empty?: ReactNode;
  className?: string;
}) {
  if (rows.length === 0 && empty) return <>{empty}</>;
  return (
    <div className={className}>
      <table className="hidden w-full border-collapse text-left text-sm sm:table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-accent-100 bg-accent-50">
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={cn("px-3 py-2.5 font-semibold text-accent-800 first:rounded-l-lg last:rounded-r-lg", c.align === "right" && "text-right", c.className)}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className="border-b border-neutral-200 last:border-0">
              {columns.map((c) => (
                <td key={c.key} className={cn("px-3 py-3 align-top", c.align === "right" && "text-right", c.className)}>
                  {c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="space-y-3 sm:hidden" aria-label={caption}>
        {rows.map((row) => (
          <li key={rowKey(row)} className="rounded-lg border border-neutral-200 bg-white p-4">
            <dl className="space-y-2 text-sm">
              {columns.map((c) => (
                <div key={c.key} className="flex justify-between gap-4">
                  <dt className="font-semibold text-muted">{c.header}</dt>
                  <dd className="text-right">{c.render(row)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}

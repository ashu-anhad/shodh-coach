"use client";

import { useMemo, useState } from "react";

import { Button } from "~/components/ui/Button";
import { Pagination } from "~/components/ui/Pagination";
import { Input } from "~/components/ui/fields";
import { downloadText } from "~/lib/calendar";
import { toCsv } from "~/lib/studio";

export interface Col<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  /** Value used for sorting and CSV. Leave out to make the column unsortable. */
  value?: (row: T) => string | number;
  align?: "right";
}

/** Searchable, sortable, paginated table with CSV export, shared by the admin lists. */
export function DataTable<T>({
  rows, columns, rowKey, caption, searchText, filters, csvName, pageSize = 15, empty = "Nothing to show.",
}: {
  rows: T[]; columns: Col<T>[]; rowKey: (r: T) => string; caption: string; searchText?: (r: T) => string;
  filters?: React.ReactNode; csvName?: string; pageSize?: number; empty?: string;
}) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [page, setPage] = useState(1);

  const shown = useMemo(() => {
    let list = q.trim() && searchText ? rows.filter((r) => searchText(r).toLowerCase().includes(q.trim().toLowerCase())) : rows;
    const col = columns.find((c) => c.key === sort?.key);
    if (col?.value && sort) list = [...list].sort((a, b) => { const x = col.value!(a), y = col.value!(b); return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * sort.dir; });
    return list;
  }, [rows, q, sort, columns, searchText]);
  const last = Math.max(1, Math.ceil(shown.length / pageSize));
  const current = Math.min(page, last);
  const slice = shown.slice((current - 1) * pageSize, current * pageSize);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        {searchText && <div className="w-full max-w-xs"><Input label="Search" type="search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></div>}
        {filters}
        {csvName && <Button size="sm" variant="secondary" className="ml-auto" onClick={() => downloadText(`${csvName}.csv`, toCsv([columns.filter((c) => c.value).map((c) => c.header), ...shown.map((r) => columns.filter((c) => c.value).map((c) => c.value!(r)))]), "text/csv")}>Export CSV</Button>}
      </div>
      <p role="status" className="mb-2 text-sm text-muted">{shown.length} {shown.length === 1 ? "result" : "results"}</p>
      {shown.length === 0 ? <p className="rounded-lg border border-dashed border-neutral-300 p-6 text-center text-muted">{empty}</p> : (
        <div className="relative overflow-x-auto rounded-lg border border-neutral-200 bg-white">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">{caption}</caption>
            <thead><tr className="border-b border-neutral-300 bg-neutral-50">{columns.map((c) => (
              <th key={c.key} scope="col" className={`px-3 py-2 ${c.align === "right" ? "text-right" : ""}`} aria-sort={sort?.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
                {c.value ? <button type="button" className="min-h-tap font-semibold" onClick={() => setSort(sort?.key === c.key ? { key: c.key, dir: sort.dir === 1 ? -1 : 1 } : { key: c.key, dir: 1 })}>{c.header}{sort?.key === c.key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}</button> : c.header}
              </th>))}</tr></thead>
            <tbody>{slice.map((r) => <tr key={rowKey(r)} className="border-b border-neutral-100 align-top">{columns.map((c) => <td key={c.key} className={`px-3 py-2 ${c.align === "right" ? "text-right" : ""}`}>{c.render(r)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
      <Pagination className="mt-3" page={current} pageSize={pageSize} total={shown.length} onPageChange={setPage} label={`${caption} pages`} />
    </div>
  );
}

"use client";

import { useMemo, useState } from "react";

import { Button } from "~/components/ui/Button";
import { Pagination } from "~/components/ui/Pagination";
import { Input } from "~/components/ui/fields";
import { listQueryString, useServerList } from "~/lib/api/lists";
import { downloadText } from "~/lib/calendar";
import { toCsv } from "~/lib/studio";

export interface Col<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  /** Value used for sorting and CSV. Leave out to make the column unsortable. In server mode the key is the server's sort name. */
  value?: (row: T) => string | number;
  align?: "right";
}

/** Reads one admin list from the server (`/api/admin/lists/[kind]`): search, filters, sorting, paging and CSV happen there. */
export interface ServerSource { kind: string; filters?: Record<string, string | undefined> }

/**
 * Searchable, sortable, paginated table with CSV export, shared by the admin lists. With `server`, the rows come from the
 * server a page at a time (API mode), so lists of any size stay fast; otherwise it works on `rows` in the browser.
 */
export function DataTable<T>({
  rows, columns, rowKey, caption, searchText, filters, csvName, pageSize = 15, empty = "Nothing to show.", server,
}: {
  rows: T[]; columns: Col<T>[]; rowKey: (r: T) => string; caption: string; searchText?: (r: T) => string;
  filters?: React.ReactNode; csvName?: string; pageSize?: number; empty?: string; server?: ServerSource;
}) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [page, setPage] = useState(1);
  const filterKey = JSON.stringify(server?.filters ?? {});
  const [seenFilters, setSeenFilters] = useState(filterKey);
  if (seenFilters !== filterKey) { setSeenFilters(filterKey); setPage(1); } // a new filter starts again at page 1

  const dir = sort?.dir === 1 ? "asc" : "desc";
  const remote = useServerList<T>(server?.kind ?? null, { q, sort: sort?.key, dir, page, size: pageSize, filters: server?.filters });

  const local = useMemo(() => {
    if (server) return [];
    let list = q.trim() && searchText ? rows.filter((r) => searchText(r).toLowerCase().includes(q.trim().toLowerCase())) : rows;
    const col = columns.find((c) => c.key === sort?.key);
    if (col?.value && sort) list = [...list].sort((a, b) => { const x = col.value!(a), y = col.value!(b); return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * sort.dir; });
    return list;
  }, [server, rows, q, sort, columns, searchText]);

  const total = server ? remote.total : local.length;
  const last = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(page, last);
  const slice = server ? remote.rows : local.slice((current - 1) * pageSize, current * pageSize);
  const csvCols = columns.filter((c) => c.value);
  const loading = !!server && remote.loading;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        {(searchText || server) && <div className="w-full max-w-xs"><Input label="Search" type="search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></div>}
        {filters}
        {csvName && (server
          ? <a href={`/api/admin/lists/${server.kind}?${listQueryString({ q, sort: sort?.key, dir, filters: server.filters, format: "csv" })}`} download={`${csvName}.csv`} className="ml-auto inline-flex min-h-tap items-center rounded-md border border-neutral-300 bg-white px-3 text-sm font-medium hover:bg-neutral-50">Export CSV</a>
          : <Button size="sm" variant="secondary" className="ml-auto" onClick={() => downloadText(`${csvName}.csv`, toCsv([csvCols.map((c) => c.header), ...local.map((r) => csvCols.map((c) => c.value!(r)))]), "text/csv")}>Export CSV</Button>)}
      </div>
      <p role="status" className="mb-2 text-sm text-muted">{loading ? "Loading…" : `${total} ${total === 1 ? "result" : "results"}`}</p>
      {server && remote.error && <p role="alert" className="mb-2 text-sm text-danger">{remote.error}</p>}
      {total === 0 && !loading ? <p className="rounded-2xl border border-dashed border-neutral-300 bg-surface p-8 text-center text-muted">{empty}</p> : (
        <div className="relative overflow-x-auto rounded-2xl border border-neutral-200 bg-white" aria-busy={loading || undefined}>
          <table className="w-full text-left text-sm">
            <caption className="sr-only">{caption}</caption>
            <thead><tr className="border-b border-accent-100 bg-accent-50 text-accent-800">{columns.map((c) => (
              <th key={c.key} scope="col" className={`px-3 py-2 ${c.align === "right" ? "text-right" : ""}`} aria-sort={sort?.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
                {c.value ? <button type="button" className="min-h-tap font-semibold" onClick={() => { setSort(sort?.key === c.key ? { key: c.key, dir: sort.dir === 1 ? -1 : 1 } : { key: c.key, dir: 1 }); setPage(1); }}>{c.header}{sort?.key === c.key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}</button> : c.header}
              </th>))}</tr></thead>
            <tbody>{slice.map((r) => <tr key={rowKey(r)} className="border-b border-neutral-100 align-top last:border-0 hover:bg-neutral-50">{columns.map((c) => <td key={c.key} className={`px-3 py-2 ${c.align === "right" ? "text-right" : ""}`}>{c.render(r)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
      <Pagination className="mt-3" page={current} pageSize={pageSize} total={total} onPageChange={setPage} label={`${caption} pages`} />
    </div>
  );
}

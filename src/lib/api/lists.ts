import { useEffect, useState, useSyncExternalStore } from "react";

import { api } from "./client";

/*
 * Admin lists read from the server one page at a time (API mode). After any admin change, `bumpLists()` makes every open
 * list fetch its page again, so a table never shows a stale row next to a confirmation toast.
 */

let version = 0;
const listeners = new Set<() => void>();
export function bumpLists() {
  version++;
  listeners.forEach((l) => l());
}
const useListsVersion = () => useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => version, () => 0);

export interface ServerListParams { q: string; sort?: string; dir: "asc" | "desc"; page: number; size: number; filters?: Record<string, string | undefined> }

export function listQueryString(p: Omit<ServerListParams, "page" | "size"> & { page?: number; size?: number; format?: "csv" }) {
  const qs = new URLSearchParams();
  if (p.q.trim()) qs.set("q", p.q.trim());
  if (p.sort) qs.set("sort", p.sort);
  qs.set("dir", p.dir);
  if (p.page) qs.set("page", String(p.page));
  if (p.size) qs.set("size", String(p.size));
  for (const [k, v] of Object.entries(p.filters ?? {})) if (v) qs.set(`f.${k}`, v);
  if (p.format) qs.set("format", p.format);
  return qs.toString();
}

/** One page of an admin list. Search is debounced so typing does not send a request per key. */
export function useServerList<T>(kind: string | null, p: ServerListParams): { rows: T[]; total: number; loading: boolean; error: string } {
  const [q, setQ] = useState(p.q);
  useEffect(() => {
    const t = setTimeout(() => setQ(p.q), 300);
    return () => clearTimeout(t);
  }, [p.q]);
  const r = useAdminFetch<{ rows: T[]; total: number }>(kind ? `/api/admin/lists/${kind}?${listQueryString({ ...p, q })}` : null, true);
  return { rows: r.data?.rows ?? [], total: r.data?.total ?? 0, loading: r.loading, error: r.error };
}

/**
 * Any admin read (dashboard, a person's 360 view, a report), fetched again after every admin change. `path` null skips it.
 * With `keepPrevious`, the last answer stays on screen while the next one loads (a table changing page does not flash empty).
 */
export function useAdminFetch<T>(path: string | null, keepPrevious = false): { data: T | null; loading: boolean; error: string } {
  const v = useListsVersion();
  const want = path ? `${v}|${path}` : null;
  const [res, setRes] = useState<{ key: string | null; data: T | null; error: string }>({ key: null, data: null, error: "" });
  useEffect(() => {
    if (!path) return;
    let live = true;
    const key = `${v}|${path}`;
    api<T>("GET", path).then(
      (data) => live && setRes({ key, data, error: "" }),
      (e: Error) => live && setRes((s) => ({ key, data: keepPrevious ? s.data : null, error: e.message })),
    );
    return () => void (live = false);
  }, [path, v, keepPrevious]);
  const fresh = res.key === want;
  const samePath = !!res.key && res.key.slice(res.key.indexOf("|") + 1) === path;
  return { data: fresh || keepPrevious || samePath ? res.data : null, loading: !!want && !fresh, error: fresh ? res.error : "" };
}

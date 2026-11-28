"use client";

import { useMemo, useState } from "react";

import { AdminPage } from "~/components/admin/AdminPage";
import { Button } from "~/components/ui/Button";
import { Input } from "~/components/ui/fields";
import { Tabs } from "~/components/ui/Tabs";
import { downloadText } from "~/lib/calendar";
import { useAppState } from "~/lib/hooks";
import { REPORTS, type ReportKey } from "~/lib/reports";
import { toCsv } from "~/lib/studio";

const LABEL: Record<ReportKey, string> = { sales: "Sales", gst: "GST", learners: "Learners", courses: "Courses", live: "Live sessions", support: "Support" };
const iso = (d: Date) => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);

function ReportView({ kind, from, to }: { kind: ReportKey; from: string; to: string }) {
  const app = useAppState((s) => s);
  const r = useMemo(() => REPORTS[kind](app, { from, to }), [kind, app, from, to]);
  return (
    <div>
      <dl className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">{r.summary.map((x) => <div key={x.label} className="rounded-lg border border-neutral-200 bg-white p-3"><dt className="text-sm text-muted">{x.label}</dt><dd className="text-xl font-semibold">{typeof x.value === "number" ? x.value.toLocaleString("en-IN") : x.value}</dd></div>)}</dl>
      <Button size="sm" variant="secondary" className="mb-3" onClick={() => downloadText(`${kind}-${from}-to-${to}.csv`, toCsv([r.columns, ...r.rows]), "text/csv")}>Export CSV</Button>
      {r.rows.length === 0 ? <p className="rounded-lg border border-dashed border-neutral-300 p-6 text-center text-muted">No data in this date range.</p> : (
        <div className="relative max-h-[28rem] overflow-auto rounded-lg border border-neutral-200 bg-white"><table className="w-full text-left text-sm"><caption className="sr-only">{LABEL[kind]} report</caption>
          <thead className="sticky top-0 bg-neutral-50"><tr className="border-b border-neutral-300">{r.columns.map((c) => <th key={c} scope="col" className="px-3 py-2">{c}</th>)}</tr></thead>
          <tbody>{r.rows.map((row, i) => <tr key={i} className="border-b border-neutral-100">{row.map((cell, j) => <td key={j} className="px-3 py-2">{typeof cell === "number" ? cell.toLocaleString("en-IN") : cell}</td>)}</tr>)}</tbody></table></div>
      )}
    </div>
  );
}

export default function AdminReportsPage() {
  const [from, setFrom] = useState(() => iso(new Date(Date.now() - 90 * 86400e3)));
  const [to, setTo] = useState(() => iso(new Date()));
  return (
    <AdminPage title="Reports" description="Choose a date range, read the numbers, and export them." permission={["report.view"]}>
      <div className="mb-4 flex flex-wrap items-end gap-3"><Input label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /><Input label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <div className="flex gap-2">{[["Last 30 days", 30], ["Last 90 days", 90], ["This year", 365]].map(([l, d]) => <Button key={String(l)} size="sm" variant="ghost" onClick={() => { setFrom(iso(new Date(Date.now() - Number(d) * 86400e3))); setTo(iso(new Date())); }}>{l}</Button>)}</div></div>
      <Tabs label="Reports" tabs={(Object.keys(LABEL) as ReportKey[]).map((k) => ({ id: k, label: LABEL[k], content: <ReportView kind={k} from={from} to={to} /> }))} />
    </AdminPage>
  );
}

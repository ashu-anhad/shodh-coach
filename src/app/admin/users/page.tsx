"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { type Col, DataTable } from "~/components/admin/DataTable";
import { Badge } from "~/components/ui/Card";
import { Select } from "~/components/ui/fields";
import { formatDateTime } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import { importUsersCsv } from "~/lib/services/admin";
import type { Role, User } from "~/lib/types";

const ROLES: Role[] = ["learner", "instructor", "mentor", "ta", "support", "content_manager", "finance", "super_admin"];

export default function AdminUsersPage() {
  const users = useAppState((s) => s.users);
  const enrolments = useAppState((s) => s.enrolments);
  const run = useAction();
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [result, setResult] = useState("");
  const rows = useMemo(() => users.filter((u) => (!role || u.roles.includes(role as Role)) && (!status || u.status === status)), [users, role, status]);
  const courses = (u: User) => enrolments.filter((e) => e.userId === u.id && e.status === "active").length;

  const columns: Col<User>[] = [
    { key: "n", header: "Name", render: (u) => <Link className="font-medium underline" href={`/admin/users/${u.id}`}>{u.fullName}</Link>, value: (u) => u.fullName },
    { key: "e", header: "Email", render: (u) => u.email, value: (u) => u.email },
    { key: "r", header: "Roles", render: (u) => u.roles.join(", "), value: (u) => u.roles.join(" ") },
    { key: "c", header: "Courses", align: "right", render: courses, value: courses },
    { key: "j", header: "Joined", render: (u) => formatDateTime(u.createdAt, "date"), value: (u) => u.createdAt },
    { key: "s", header: "Status", render: (u) => <span className="inline-flex gap-1"><Badge tone={u.status === "active" ? "success" : "danger"}>{u.status}</Badge>{!u.emailVerified && <Badge tone="warning">Unverified</Badge>}</span>, value: (u) => u.status },
  ];

  return (
    <AdminPage title="Users" description="Search, open a learner's full record, and manage access." permission={["user.view"]}>
      <section aria-labelledby="imp" className="mb-4 rounded-lg border border-neutral-200 bg-white p-3">
        <h2 id="imp" className="font-semibold">Import learners from CSV</h2>
        <p className="text-sm text-muted">Columns: <code>name, email, mobile</code>. Each new person gets an email to set a password. Existing emails are skipped.</p>
        <label className="mt-1 block text-sm">CSV file<input type="file" accept=".csv,text/csv" className="mt-1 block min-h-tap" onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          await run(async () => { const r = await importUsersCsv(await f.text()); setResult(`${r.created} created, ${r.skipped} already existed${r.errors.length ? `. Problems: ${r.errors.join(" ")}` : ""}`); }, "Import finished");
        }} /></label>
        {result && <p role="status" className="mt-2 text-sm">{result}</p>}
      </section>
      <DataTable rows={rows} columns={columns} rowKey={(u) => u.id} caption="Users" csvName="users" searchText={(u) => `${u.fullName} ${u.email} ${u.mobile ?? ""}`}
        filters={<><Select label="Role" value={role} onChange={(e) => setRole(e.target.value)} placeholder="All roles" options={ROLES.map((r) => ({ value: r, label: r.replace("_", " ") }))} /><Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All" options={[{ value: "active", label: "Active" }, { value: "blocked", label: "Blocked" }]} /></>} />
    </AdminPage>
  );
}

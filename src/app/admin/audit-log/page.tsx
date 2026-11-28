"use client";

import { AdminPage } from "~/components/admin/AdminPage";
import { type Col, DataTable } from "~/components/admin/DataTable";
import { formatDateTime } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import type { AuditEntry } from "~/lib/types";

export default function AuditLogPage() {
  const audit = useAppState((s) => s.audit);
  const users = useAppState((s) => s.users);
  const name = (id: string) => users.find((u) => u.id === id)?.fullName ?? id;
  const columns: Col<AuditEntry>[] = [
    { key: "t", header: "When", render: (a) => formatDateTime(a.createdAt), value: (a) => a.createdAt },
    { key: "u", header: "Who", render: (a) => name(a.actorId), value: (a) => name(a.actorId) },
    { key: "a", header: "Action", render: (a) => <span className="font-mono text-xs">{a.action}</span>, value: (a) => a.action },
    { key: "e", header: "Record", render: (a) => a.entity, value: (a) => a.entity },
    { key: "d", header: "Detail", render: (a) => a.detail, value: (a) => a.detail },
  ];
  return (
    <AdminPage title="Audit log" description="Every change made by staff. It cannot be edited." permission={["audit.view"]}>
      <DataTable rows={audit} columns={columns} rowKey={(a) => a.id} caption="Audit log" csvName="audit-log" pageSize={20} searchText={(a) => `${a.action} ${a.entity} ${a.detail} ${name(a.actorId)}`} />
    </AdminPage>
  );
}

"use client";

import { AdminPage } from "~/components/admin/AdminPage";
import { type Col, DataTable } from "~/components/admin/DataTable";
import { API_MODE } from "~/lib/api/mode";
import { formatDateTime } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import type { AuditEntry } from "~/lib/types";

export default function AuditLogPage() {
  const audit = useAppState((s) => s.audit);
  const users = useAppState((s) => s.users);
  // API mode rows carry the actor's name; the demo looks it up.
  const name = (a: AuditEntry & { actorName?: string }) => a.actorName ?? users.find((u) => u.id === a.actorId)?.fullName ?? a.actorId;
  const columns: Col<AuditEntry & { actorName?: string }>[] = [
    { key: "when", header: "When", render: (a) => formatDateTime(a.createdAt), value: (a) => a.createdAt },
    { key: "who", header: "Who", render: name, value: name },
    { key: "action", header: "Action", render: (a) => <span className="font-mono text-xs">{a.action}</span>, value: (a) => a.action },
    { key: "record", header: "Record", render: (a) => a.entity, value: (a) => a.entity },
    { key: "d", header: "Detail", render: (a) => a.detail },
  ];
  return (
    <AdminPage title="Audit log" description="Every change made by staff. It cannot be edited." permission={["audit.view"]}>
      <DataTable rows={API_MODE ? [] : audit} columns={columns} rowKey={(a) => a.id} caption="Audit log" csvName="audit-log" pageSize={20} searchText={(a) => `${a.action} ${a.entity} ${a.detail} ${name(a)}`} server={API_MODE ? { kind: "audit" } : undefined} />
    </AdminPage>
  );
}

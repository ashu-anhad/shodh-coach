"use client";

import { useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { Button } from "~/components/ui/Button";
import { useAdminExtras } from "~/lib/api/client";
import { API_MODE } from "~/lib/api/mode";
import { ALL_PERMISSIONS } from "~/lib/permissions";
import { useAppState } from "~/lib/hooks";
import { saveRolePermissions } from "~/lib/services/admin";
import type { Role } from "~/lib/types";

const ROLES: Role[] = ["learner", "instructor", "mentor", "ta", "support", "content_manager", "finance", "super_admin"];

export default function AdminRolesPage() {
  const table = useAppState((s) => s.rolePermissions);
  const users = useAppState((s) => s.users);
  const extras = useAdminExtras();
  const holders = (r: Role) => (API_MODE ? (extras.roleCounts[r] ?? 0) : users.filter((u) => u.roles.includes(r)).length);
  const run = useAction();
  const [draft, setDraft] = useState<Record<string, string[]>>({});
  const current = (r: Role) => draft[r] ?? table[r] ?? [];
  const toggle = (r: Role, p: string) => setDraft({ ...draft, [r]: current(r).includes(p) ? current(r).filter((x) => x !== p) : [...current(r), p] });

  return (
    <AdminPage title="Roles and permissions" description="Who can do what. A change applies to everyone with that role at once." permission={["role.manage"]}>
      <div className="relative overflow-x-auto rounded-lg border border-neutral-200 bg-white">
        <table className="w-full text-left text-sm"><caption className="sr-only">Permissions by role</caption>
          <thead><tr className="border-b border-neutral-300 bg-neutral-50"><th scope="col" className="px-3 py-2">Permission</th>{ROLES.map((r) => <th key={r} scope="col" className="px-2 py-2 text-center">{r.replace("_", " ")}<span className="block text-xs font-normal text-muted">{holders(r)} users</span></th>)}</tr></thead>
          <tbody>{ALL_PERMISSIONS.map((p) => (
            <tr key={p} className="border-b border-neutral-100"><th scope="row" className="px-3 py-1 font-mono text-xs font-normal">{p}</th>
              {ROLES.map((r) => <td key={r} className="px-2 text-center"><input type="checkbox" className="size-5" aria-label={`${r.replace("_", " ")} can ${p}`} checked={r === "super_admin" || current(r).includes(p)} disabled={r === "super_admin"} onChange={() => toggle(r, p)} /></td>)}</tr>))}</tbody></table>
      </div>
      <p className="mt-2 text-sm text-muted">The super admin role always has every permission. Changes apply after you save a role.</p>
      <div className="mt-3 flex flex-wrap gap-2">{ROLES.filter((r) => r !== "super_admin" && draft[r]).map((r) => <Button key={r} size="sm" onClick={async () => { if (await run(() => saveRolePermissions(r, draft[r]), `${r.replace("_", " ")} saved`)) setDraft(({ [r]: _, ...rest }) => { void _; return rest; }); }}>Save {r.replace("_", " ")}</Button>)}</div>
    </AdminPage>
  );
}

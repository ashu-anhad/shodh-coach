"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { NeedPermission } from "~/components/studio/NeedPermission";
import { SessionForm } from "~/components/studio/SessionForm";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/EmptyState";
import { Modal } from "~/components/ui/Modal";
import { formatDateTime } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { can } from "~/lib/permissions";
import { SESSION_TYPE_LABEL } from "~/lib/selectors";

export default function StudioSessionsPage() {
  const router = useRouter();
  const { user } = useCurrentUser();
  const sessions = useAppState((s) => s.sessions);
  const [open, setOpen] = useState(false);
  const list = useMemo(() => sessions.filter((s) => user && (can(user, "session.manage") || s.hostIds.includes(user.id))).sort((a, b) => b.startsAt.localeCompare(a.startsAt)), [sessions, user]);
  return (
    <NeedPermission any={["session.manage_own", "session.manage"]}>
      <PageTitle>Live sessions</PageTitle>
      <PageHeader title="Live sessions" description="Create sessions, see who registered and mark attendance." actions={<Button onClick={() => setOpen(true)}>New session</Button>} />
      {list.length === 0 ? <EmptyState title="No sessions yet" action={<Button onClick={() => setOpen(true)}>New session</Button>} /> : (
        <ul className="grid gap-3">{list.map((s) => (
          <li key={s.id} className="rounded-lg border border-neutral-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-2"><h2 className="font-display text-lg font-semibold"><Link className="hover:underline" href={`/studio/sessions/${s.id}`}>{s.title}</Link></h2><Badge tone={s.status === "scheduled" ? "success" : s.status === "cancelled" ? "danger" : "neutral"}>{s.status}</Badge><Badge>{SESSION_TYPE_LABEL[s.type]}</Badge></div>
            <p className="mt-1 text-sm text-muted">{formatDateTime(s.startsAt, "datetime", user?.timeZone)} · {s.registered}{s.capacity ? ` of ${s.capacity}` : ""} registered</p>
          </li>
        ))}</ul>
      )}
      <Modal size="lg" open={open} onClose={() => setOpen(false)} title="New live session" description="Plan the session; learners register on its page."><SessionForm onDone={(id) => router.push(`/studio/sessions/${id}`)} /></Modal>
    </NeedPermission>
  );
}

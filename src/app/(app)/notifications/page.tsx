"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/EmptyState";
import { Select } from "~/components/ui/fields";
import { formatDateTime } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { markAllNotificationsRead, markNotificationRead } from "~/lib/services/account";

const CATEGORY = { account: "Account", orders: "Orders", learning: "Learning", live: "Live sessions", mentoring: "Mentoring", support: "Support", marketing: "Offers" } as const;

export default function NotificationsPage() {
  const { user } = useCurrentUser();
  const all = useAppState((s) => s.notifications);
  const [category, setCategory] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const list = useMemo(
    () => all.filter((n) => n.userId === user?.id && (!category || n.category === category) && (!unreadOnly || !n.read)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [all, user, category, unreadOnly],
  );
  const unread = all.filter((n) => n.userId === user?.id && !n.read).length;

  return (
    <>
      <PageTitle>Notifications</PageTitle>
      <PageHeader title="Notifications" description={unread ? `${unread} unread` : "You are all caught up."} actions={<Button variant="secondary" disabled={!unread} onClick={markAllNotificationsRead}>Mark all as read</Button>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Select label="Category" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="All" options={Object.entries(CATEGORY).map(([value, label]) => ({ value, label }))} />
        <button type="button" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(!unreadOnly)} className={`min-h-tap rounded-md border px-4 text-sm font-medium ${unreadOnly ? "border-accent bg-accent text-accent-fg" : "border-neutral-300 bg-white"}`}>Unread only</button>
        <Link href="/account#notifications" className="min-h-tap self-center text-sm underline">Notification settings</Link>
      </div>
      {list.length === 0 ? <EmptyState title="No notifications" description="Course, order and session updates will show up here." /> : (
        <ul className="grid gap-2">
          {list.map((n) => (
            <li key={n.id} className={`rounded-lg border p-3 ${n.read ? "border-neutral-200 bg-white" : "border-accent-200 bg-accent-50"}`}>
              <div className="flex flex-wrap items-center gap-2">
                {!n.read && <span className="size-2 rounded-full bg-accent" aria-hidden="true" />}
                <span className="font-medium">{n.title}</span>{!n.read && <span className="sr-only">(unread)</span>}
                <Badge>{CATEGORY[n.category]}</Badge>
                <span className="ml-auto text-xs text-muted">{formatDateTime(n.createdAt)}</span>
              </div>
              <p className="mt-1 text-sm">{n.body}</p>
              <div className="mt-2 flex gap-3 text-sm">
                {n.href && <Link href={n.href} className="underline" onClick={() => markNotificationRead(n.id)}>Open</Link>}
                {!n.read && <button type="button" className="min-h-tap underline" onClick={() => markNotificationRead(n.id)}>Mark as read</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

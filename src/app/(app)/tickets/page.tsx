"use client";

import Link from "next/link";
import { useMemo } from "react";

import { TICKET_STATUS } from "~/components/support/status";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/EmptyState";
import { formatDateTime } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { TICKET_CATEGORY } from "~/lib/services/tickets";

export default function TicketsPage() {
  const { user } = useCurrentUser();
  const all = useAppState((s) => s.tickets);
  const mine = useMemo(() => all.filter((t) => t.userId === user?.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [all, user]);
  const zone = user?.timeZone ?? "Asia/Kolkata";
  return (
    <>
      <PageTitle>Support</PageTitle>
      <PageHeader title="Support tickets" description="For problems with payments, access or the site. For questions about your studies, use Doubts." actions={<Button href="/tickets/new">New ticket</Button>} />
      <p className="mb-4 text-sm text-muted">Looking for a quick answer? Try the <Link className="underline" href="/help">help centre</Link> first.</p>
      {mine.length === 0 ? <EmptyState title="No tickets" description="Something wrong with a payment or your access? Tell us." action={<Button href="/tickets/new">New ticket</Button>} /> : (
        <ul className="grid gap-3">
          {mine.map((t) => (
            <li key={t.id} className="rounded-lg border border-neutral-200 bg-white p-4">
              <div className="flex flex-wrap items-center gap-2"><h2 className="font-display text-lg font-semibold"><Link className="hover:underline" href={`/tickets/${t.ticketNo}`}>{t.subject}</Link></h2><Badge tone={TICKET_STATUS[t.status].tone}>{TICKET_STATUS[t.status].label}</Badge></div>
              <p className="mt-1 text-sm text-muted">{t.ticketNo} · {TICKET_CATEGORY[t.category]} · updated {formatDateTime(t.updatedAt, "datetime", zone)}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

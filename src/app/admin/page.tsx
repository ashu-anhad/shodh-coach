"use client";

import Link from "next/link";
import { useMemo } from "react";

import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { useAdminFetch } from "~/lib/api/lists";
import { API_MODE } from "~/lib/api/mode";
import { formatDateTime, formatPaise } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { can } from "~/lib/permissions";
import type { AuditEntry } from "~/lib/types";
import { useNow } from "~/lib/useNow";
import { SectionHeading } from "~/components/ui/Section";

function Tile({ label, value, href, tone }: { label: string; value: string | number; href?: string; tone?: "alert" }) {
  // The link sits inside <dt> (a <dl> may only hold dt/dd groups); its ::after covers the tile so all of it stays clickable.
  return (
    <div className="relative rounded-lg border border-neutral-200 bg-white p-4 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus hover:[&_a]:underline">
      <dt className="text-sm text-muted">{href ? <Link href={href} className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">{label}</Link> : label}</dt>
      <dd className={`mt-1 text-2xl font-semibold ${tone === "alert" && Number(value) > 0 ? "text-danger" : ""}`}>{value}</dd>
    </div>
  );
}

export default function AdminHomePage() {
  const { user } = useCurrentUser();
  const app = useAppState((s) => s);
  const now = useNow(60_000);
  // API mode: the figures are counted in the database (the browser never holds every order or user).
  const server = useAdminFetch<{ metrics: Record<string, number>; recent: (AuditEntry & { actorName: string })[] }>(API_MODE ? "/api/admin/overview" : null);
  const demo = useMemo(() => {
    const day30 = (now ?? 0) - 30 * 86400e3;
    const paid = app.orders.filter((o) => (o.status === "paid" || o.status === "partially_refunded") && o.paidAt && new Date(o.paidAt).getTime() >= day30);
    return {
      revenue: paid.reduce((t, o) => t + o.totalPaise - (o.refundedPaise ?? 0), 0), orders: paid.length,
      learners: app.users.filter((u) => u.roles.includes("learner")).length,
      newLearners: app.users.filter((u) => u.roles.includes("learner") && new Date(u.createdAt).getTime() >= day30).length,
      active: app.enrolments.filter((e) => e.status === "active").length,
      refunds: app.refunds.filter((r) => r.status === "requested").length,
      review: app.courses.filter((c) => c.status === "in_review").length,
      tickets: app.tickets.filter((t) => t.status === "open").length,
      doubts: app.doubts.filter((d) => ["open", "reopened", "in_progress"].includes(d.status) && now !== null && now - new Date(d.createdAt).getTime() > 48 * 3600e3).length,
      pendingOrders: app.orders.filter((o) => o.status === "pending").length,
      leads: app.leads.filter((l) => (l.status ?? "new") === "new").length,
      names: app.certificates.filter((c) => c.nameCorrection?.status === "pending").length,
    };
  }, [app, now]);
  const m = API_MODE ? { revenue: 0, orders: 0, learners: 0, newLearners: 0, active: 0, refunds: 0, review: 0, tickets: 0, doubts: 0, pendingOrders: 0, leads: 0, names: 0, ...server.data?.metrics, ...(server.data ? { active: server.data.metrics.activeEnrolments ?? 0 } : {}) } : demo;
  const recent = API_MODE ? (server.data?.recent ?? []) : app.audit.slice(0, 8).map((a) => ({ ...a, actorName: app.users.find((u) => u.id === a.actorId)?.fullName ?? "" }));
  if (!user) return null;

  return (
    <>
      <PageTitle>Admin dashboard</PageTitle>
      <PageHeader title="Dashboard" description="The last 30 days, and what needs a decision." />
      {server.error && <p role="alert" className="mb-3 text-sm text-danger">{server.error}</p>}
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {can(user, "order.view") && <><Tile label="Net sales (30 days)" value={formatPaise(m.revenue)} href="/admin/reports" /><Tile label="Orders (30 days)" value={m.orders} href="/admin/orders" /></>}
        {can(user, "user.view") && <><Tile label="Learners" value={m.learners} href="/admin/users" /><Tile label="New learners (30 days)" value={m.newLearners} /></>}
        <Tile label="Active enrolments" value={m.active} />
      </dl>
      <SectionHeading icon="info" tone="teal" title="Needs attention" className="mt-8 mb-4" />
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {can(user, "order.manage") && <><Tile label="Refund requests" value={m.refunds} href="/admin/refunds" tone="alert" /><Tile label="Pending payments" value={m.pendingOrders} href="/admin/orders" tone="alert" /></>}
        {can(user, "course.manage") && <><Tile label="Courses in review" value={m.review} href="/admin/courses" tone="alert" /><Tile label="Name corrections" value={m.names} href="/admin/certificates" tone="alert" /></>}
        {can(user, "support.manage") && <><Tile label="Open tickets" value={m.tickets} href="/admin/support" tone="alert" /><Tile label="Doubts over 48 hours" value={m.doubts} href="/admin/doubts" tone="alert" /></>}
        {can(user, "lead.view") && <Tile label="New leads" value={m.leads} href="/admin/leads" tone="alert" />}
      </dl>
      {can(user, "audit.view") && (
        <section aria-labelledby="act" className="mt-8"><SectionHeading id="act" icon="info" tone="marigold" title="Recent activity" className="mb-4" />
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">{recent.map((a) => <li key={a.id} className="p-3 text-sm"><span className="font-medium">{a.action}</span> · {a.entity}<span className="block text-muted">{a.actorName} · {formatDateTime(a.createdAt)} · {a.detail}</span></li>)}</ul>
          <Link href="/admin/audit-log" className="mt-2 inline-block text-sm underline">Open the audit log</Link></section>
      )}
    </>
  );
}

"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";

import { useAction } from "~/components/admin/AdminPage";
import { NotFoundPage } from "~/components/layout/ErrorPages";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { NeedPermission } from "~/components/studio/NeedPermission";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Checkbox, Input, Select } from "~/components/ui/fields";
import { useAdminFetch } from "~/lib/api/lists";
import { API_MODE } from "~/lib/api/mode";
import { formatDateTime, formatPaise } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { can } from "~/lib/permissions";
import { adminEnrol, adminExtend, adminRevoke, sendPasswordReset, setUserBlocked, setUserRoles } from "~/lib/services/admin";
import { isEnrolmentLive } from "~/lib/selectors";
import type { AuditEntry, Certificate, Doubt, Enrolment, Order, Role, Subscription, SupportTicket, User } from "~/lib/types";
import { SectionHeading } from "~/components/ui/Section";

interface View { user: User; enrolments: Enrolment[]; courseTitles: Record<string, string>; orders: Order[]; tickets: SupportTicket[]; doubts: Doubt[]; certificates: Certificate[]; subscription: Subscription | null; trail: AuditEntry[] }

const ROLES: Role[] = ["learner", "instructor", "mentor", "ta", "support", "content_manager", "finance", "super_admin"];

export default function User360Page() {
  const { id } = useParams<{ id: string }>();
  const { user: me } = useCurrentUser();
  const app = useAppState((s) => s);
  const run = useAction();
  const [courseId, setCourseId] = useState("");
  const [days, setDays] = useState("");
  const [roles, setRoles] = useState<Role[] | null>(null);
  // API mode: the server gathers the person's record; it is fetched again after every change made here.
  const server = useAdminFetch<View>(API_MODE ? `/api/admin/users/${id}` : null);
  const demo = useMemo<View | null>(() => {
    const user = API_MODE ? undefined : app.users.find((x) => x.id === id);
    if (!user) return null;
    return {
      user, enrolments: app.enrolments.filter((e) => e.userId === id), courseTitles: {}, orders: app.orders.filter((o) => o.userId === id), tickets: app.tickets.filter((t) => t.userId === id), doubts: app.doubts.filter((d) => d.userId === id),
      certificates: app.certificates.filter((c) => c.userId === id), subscription: app.subscriptions.find((s) => s.userId === id) ?? null, trail: app.audit.filter((a) => a.entity.includes(user.email) || a.entity.includes(user.id)).slice(0, 6),
    };
  }, [app, id]);
  const view = API_MODE ? server.data : demo;
  if (API_MODE && !view && server.loading) return <p role="status" className="text-muted">Loading…</p>;
  if (!view || !me) return <NotFoundPage />;

  const { user: u, enrolments: enrols, orders, tickets, doubts, certificates: certs, subscription: sub, trail } = view;
  const courseName = (cid: string) => view.courseTitles[cid] ?? app.courses.find((c) => c.id === cid)?.title ?? cid;
  const editRoles = roles ?? u.roles;

  return (
    <NeedPermission any={["user.view"]}>
      <PageTitle>{u.fullName}</PageTitle>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted"><Link href="/admin/users" className="underline">Users</Link></nav>
      <PageHeader title={u.fullName} description={`${u.email}${u.mobile ? ` · ${u.mobile}` : ""} · joined ${formatDateTime(u.createdAt, "date")}`}
        actions={<>{can(me, "user.manage") && <Button variant="secondary" onClick={() => run(() => sendPasswordReset(u.id), "Reset link sent")}>Send password reset</Button>}{can(me, "user.manage") && <Button variant={u.status === "active" ? "danger" : "primary"} onClick={() => run(() => setUserBlocked(u.id, u.status === "active"), u.status === "active" ? "User blocked" : "User reactivated")}>{u.status === "active" ? "Block user" : "Unblock user"}</Button>}</>} />
      <div className="mb-6 flex flex-wrap gap-2"><Badge tone={u.status === "active" ? "success" : "danger"}>{u.status}</Badge>{!u.emailVerified && <Badge tone="warning">Email not verified</Badge>}{!u.onboarded && <Badge>Not onboarded</Badge>}{u.roles.map((r) => <Badge key={r} tone="accent">{r.replace("_", " ")}</Badge>)}{sub && <Badge tone="success">Membership: {app.plans.find((p) => p.id === sub.planId)?.name} ({sub.status})</Badge>}</div>

      <div className="grid gap-8">
        {u.profile && <section aria-labelledby="pf"><SectionHeading id="pf" icon="file" tone="teal" title="Profile" className="mb-4" /><p className="text-sm">{u.profile.discipline} · {app.stages.find((s) => s.id === u.profile?.stageId)?.title} · {u.profile.institution}{u.profile.topic && <> · “{u.profile.topic}”</>}</p></section>}

        {can(me, "role.manage") && (
          <section aria-labelledby="rl"><SectionHeading id="rl" icon="shield" tone="marigold" title="Roles" className="mb-4" />
            <div className="grid gap-1 rounded-2xl border border-neutral-200 bg-white p-3 sm:grid-cols-4">{ROLES.map((r) => <Checkbox key={r} label={r.replace("_", " ")} checked={editRoles.includes(r)} onChange={(e) => setRoles(e.target.checked ? [...editRoles, r] : editRoles.filter((x) => x !== r))} />)}</div>
            <Button className="mt-3" size="sm" disabled={!roles} onClick={async () => { if (await run(() => setUserRoles(u.id, editRoles), "Roles saved")) setRoles(null); }}>Save roles</Button></section>
        )}

        <section aria-labelledby="en"><SectionHeading id="en" icon="book" tone="rose" title={<>Enrolments ({enrols.filter((e) => isEnrolmentLive(e)).length} active)</>} className="mb-4" />
          {enrols.length === 0 ? <p className="text-muted">None.</p> : (
            <ul className="grid gap-2">{enrols.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-white p-3 text-sm">
                <span><span className="font-medium">{courseName(e.courseId)}</span> <Badge tone={isEnrolmentLive(e) ? "success" : "neutral"}>{isEnrolmentLive(e) ? "Active" : e.status}</Badge> <span className="text-muted">via {e.source} · {e.expiresAt ? `until ${formatDateTime(e.expiresAt, "date")}` : "lifetime"}</span></span>
                {can(me, "enrolment.manage") && <span className="flex gap-2"><Button size="sm" variant="secondary" onClick={() => run(() => adminExtend(e.id, 30), "Extended by 30 days")}>Extend 30 days<span className="sr-only"> for {courseName(e.courseId)}</span></Button>{e.status === "active" && <Button size="sm" variant="ghost" onClick={() => run(() => adminRevoke(e.id, "Revoked by an administrator"), "Access revoked")}>Revoke<span className="sr-only"> {courseName(e.courseId)}</span></Button>}</span>}
              </li>))}</ul>
          )}
          {can(me, "enrolment.manage") && (
            <form className="mt-4 grid items-end gap-3 rounded-2xl border border-accent-100 bg-accent-50 p-4 sm:grid-cols-[1fr_14rem_auto]" onSubmit={async (e) => { e.preventDefault(); if (await run(() => adminEnrol(u.id, courseId, days ? Number(days) : undefined), "Enrolled")) { setCourseId(""); setDays(""); } }}>
              <Select label="Enrol in a course" value={courseId} onChange={(e) => setCourseId(e.target.value)} placeholder="Choose" options={app.courses.filter((c) => c.status === "published").map((c) => ({ value: c.id, label: c.title }))} />
              <Input label="Days" hint="Empty for the course default" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
              <Button type="submit" disabled={!courseId}>Enrol</Button>
            </form>
          )}
        </section>

        <section aria-labelledby="or"><SectionHeading id="or" icon="receipt" tone="teal" title={<>Orders ({orders.length})</>} className="mb-4" />
          {orders.length === 0 ? <p className="text-muted">None.</p> : <ul className="grid gap-1 text-sm">{orders.map((o) => <li key={o.id}>{o.orderNo} · {formatDateTime(o.createdAt, "date")} · {formatPaise(o.totalPaise)} · {o.status} · {o.items.map((i) => i.title).join(", ")}</li>)}</ul>}</section>
        <section aria-labelledby="tk"><SectionHeading id="tk" icon="help" tone="marigold" title="Support" className="mb-4" />
          <p className="text-sm">{tickets.length} tickets, {doubts.length} doubts, {certs.length} certificates.</p>
          <ul className="mt-1 grid gap-1 text-sm">{tickets.map((t) => <li key={t.id}><Link className="underline" href={`/admin/support`}>{t.ticketNo}</Link> {t.subject} ({t.status})</li>)}{doubts.map((d) => <li key={d.id}>Doubt: {d.title ?? d.text.slice(0, 50)} ({d.status})</li>)}{certs.map((c) => <li key={c.id}>Certificate {c.certificateNo} ({c.status})</li>)}</ul></section>
        {trail.length > 0 && <section aria-labelledby="au"><SectionHeading id="au" icon="info" tone="rose" title="Admin actions on this user" className="mb-4" /><ul className="grid gap-1 text-sm">{trail.map((a) => <li key={a.id}>{formatDateTime(a.createdAt)} · {a.action}: {a.detail}</li>)}</ul></section>}
      </div>
    </NeedPermission>
  );
}

"use client";

import Link from "next/link";
import { useMemo } from "react";

import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/EmptyState";
import { CERT_TYPE } from "~/components/commerce/certificateTypes";
import { formatDateTime } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";

export default function CertificatesPage() {
  const { user } = useCurrentUser();
  const all = useAppState((s) => s.certificates);
  const list = useMemo(() => all.filter((c) => c.userId === user?.id).sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)), [all, user]);
  return (
    <>
      <PageTitle>Certificates</PageTitle>
      <PageHeader title="Certificates" description="Earned by completing courses and learning paths. Anyone can verify them with the number." />
      {list.length === 0 ? <EmptyState title="No certificates yet" description="Finish every lesson of a course to earn one." action={<Button href="/dashboard">Go to My Learning</Button>} /> : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {list.map((c) => (
            <li key={c.id} className="flex flex-col rounded-lg border border-neutral-200 bg-white p-4">
              <div className="flex flex-wrap gap-2"><Badge tone="accent">{CERT_TYPE[c.type]}</Badge>{c.status === "revoked" && <Badge tone="danger">Revoked</Badge>}</div>
              <h2 className="mt-2 font-display text-lg font-semibold">{c.title}</h2>
              <p className="mt-1 text-sm text-muted">{c.hours} hours · issued {formatDateTime(c.issuedAt, "date")}</p>
              <p className="text-sm text-muted">Number {c.certificateNo}</p>
              <div className="mt-3"><Button size="sm" href={`/certificates/${c.certificateNo}`}>View certificate</Button> <Link href={`/verify/${c.certificateNo}`} className="ml-2 text-sm underline">Public check</Link></div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

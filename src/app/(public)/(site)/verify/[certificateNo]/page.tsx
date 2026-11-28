"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { FullPageSpinner } from "~/components/layout/FullPageSpinner";
import { PageTitle } from "~/components/layout/PageTitle";
import { api } from "~/lib/api/client";
import { API_MODE } from "~/lib/api/mode";
import { formatDateTime } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import type { Certificate } from "~/lib/types";

type Shown = Pick<Certificate, "certificateNo" | "recipientName" | "title" | "hours" | "issuedAt" | "status" | "revokedReason">;

export default function VerifyResultPage() {
  const { certificateNo } = useParams<{ certificateNo: string }>();
  const no = decodeURIComponent(certificateNo).toUpperCase();
  const local = useAppState((s) => s.certificates.find((c) => c.certificateNo === no));
  // API mode asks the server, which knows every certificate; the browser store only holds the learner's own.
  const [remote, setRemote] = useState<{ no: string; cert: Shown | null } | null>(null);
  useEffect(() => {
    if (!API_MODE) return;
    let live = true;
    api<{ certificate: Shown }>("GET", `/api/certificates/${encodeURIComponent(no)}`)
      .then((r) => live && setRemote({ no, cert: r.certificate }), () => live && setRemote({ no, cert: null }));
    return () => { live = false; };
  }, [no]);
  if (API_MODE && remote?.no !== no) return <FullPageSpinner />;
  const cert: Shown | undefined = API_MODE ? (remote?.cert ?? undefined) : local;
  return (
    <div className="max-w-xl">
      <PageTitle>Certificate verification</PageTitle>
      <h1 className="text-3xl font-semibold">Certificate verification</h1>
      <div role="status" className="mt-6 rounded-lg border border-neutral-200 bg-white p-5">
        {!cert && <><p className="text-lg font-semibold text-danger">Certificate not found</p><p className="mt-1 text-muted">No certificate has the number {no}. Check the number and try again.</p></>}
        {cert?.status === "revoked" && <><p className="text-lg font-semibold text-danger">This certificate has been revoked</p><p className="mt-1 text-muted">Number {cert.certificateNo}. {cert.revokedReason}</p></>}
        {cert?.status === "valid" && (
          <>
            <p className="text-lg font-semibold text-success">Valid certificate</p>
            <dl className="mt-3 grid gap-1 sm:grid-cols-[9rem_1fr]">
              <dt className="font-medium">Awarded to</dt><dd>{cert.recipientName}</dd>
              <dt className="font-medium">For</dt><dd>{cert.title}</dd>
              <dt className="font-medium">Hours</dt><dd>{cert.hours}</dd>
              <dt className="font-medium">Issued</dt><dd>{formatDateTime(cert.issuedAt, "date")}</dd>
              <dt className="font-medium">Number</dt><dd>{cert.certificateNo}</dd>
            </dl>
          </>
        )}
      </div>
      <p className="mt-4"><Link href="/verify" className="underline">Verify another certificate</Link></p>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useParams } from "next/navigation";

import { PageTitle } from "~/components/layout/PageTitle";
import { formatDateTime } from "~/lib/format";
import { useAppState } from "~/lib/hooks";

export default function VerifyResultPage() {
  const { certificateNo } = useParams<{ certificateNo: string }>();
  const no = decodeURIComponent(certificateNo).toUpperCase();
  const cert = useAppState((s) => s.certificates.find((c) => c.certificateNo === no));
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

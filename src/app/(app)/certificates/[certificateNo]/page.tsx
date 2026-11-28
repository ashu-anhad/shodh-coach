"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import QRCode from "react-qr-code";

import { Logo } from "~/components/layout/Logo";
import { CERT_TYPE } from "~/components/commerce/certificateTypes";
import { NotFoundPage } from "~/components/layout/ErrorPages";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button, buttonClasses } from "~/components/ui/Button";
import { Input } from "~/components/ui/fields";
import { formatDateTime } from "~/lib/format";
import { API_MODE } from "~/lib/api/mode";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { requestNameCorrection } from "~/lib/services/certificates";
import { errorMessage } from "~/lib/services/base";
import { toast } from "~/lib/toast";

export default function CertificatePage() {
  const { certificateNo } = useParams<{ certificateNo: string }>();
  const { user } = useCurrentUser();
  const cert = useAppState((s) => s.certificates.find((c) => c.certificateNo === certificateNo && c.userId === user?.id));
  const signatory = useAppState((s) => s.settings.certificate);
  const used = useAppState((s) => s.certificates.some((c) => c.userId === user?.id && c.nameCorrection));
  const [origin, setOrigin] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { const t = setTimeout(() => setOrigin(window.location.origin), 0); return () => clearTimeout(t); }, []);
  if (!cert) return <NotFoundPage />;

  const verifyUrl = `${origin}/verify/${cert.certificateNo}`;
  const issued = new Date(cert.issuedAt);
  const linkedin = `https://www.linkedin.com/profile/add?${new URLSearchParams({ startTask: "CERTIFICATION_NAME", name: cert.title, organizationName: "ShodhCoach", issueYear: String(issued.getUTCFullYear()), issueMonth: String(issued.getUTCMonth() + 1), certId: cert.certificateNo, certUrl: verifyUrl })}`;

  return (
    <>
      <PageTitle>{cert.title}</PageTitle>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        {API_MODE ? <a className={buttonClasses({})} href={`/api/me/certificates/${cert.id}/pdf`} download>Download PDF</a> : <Button onClick={() => window.print()}>Download PDF</Button>}
        <Button variant="secondary" onClick={() => window.open(linkedin, "_blank", "noopener")}>Add to LinkedIn</Button>
        <Link href="/certificates" className="text-sm underline">All certificates</Link>
      </div>
      <article aria-label="Certificate" className="mx-auto max-w-3xl rounded-lg border-4 border-double border-accent-700 bg-white p-8 text-center">
        <div className="flex justify-center"><Logo size="lg" /></div>
        <h1 className="mt-4 font-display text-3xl font-semibold">{CERT_TYPE[cert.type]}</h1>
        <p className="mt-6 text-muted">This is to certify that</p>
        <p className="mt-2 font-display text-4xl font-semibold">{cert.recipientName}</p>
        <p className="mt-6 text-muted">has successfully completed</p>
        <p className="mx-auto mt-2 max-w-xl text-xl font-medium">{cert.title}</p>
        <p className="mt-2 text-muted">{cert.hours} hours of learning · issued {formatDateTime(cert.issuedAt, "date")}</p>
        <div className="mt-8 flex flex-wrap items-end justify-between gap-4 text-left">
          <div className="text-sm"><p className="font-semibold">{signatory.signatory}</p><p className="text-muted">{signatory.signatoryTitle}</p><p className="mt-3 text-muted">Certificate no.</p><p className="font-mono">{cert.certificateNo}</p></div>
          <div className="text-center">{origin && <QRCode value={verifyUrl} size={96} />}<p className="mt-1 text-xs text-muted">Scan to verify</p></div>
        </div>
        {cert.status === "revoked" && <p className="mt-4 font-semibold text-danger">Revoked: {cert.revokedReason}</p>}
      </article>

      <section aria-labelledby="fix" className="no-print mx-auto mt-6 max-w-3xl rounded-lg border border-neutral-200 bg-white p-4">
        <h2 id="fix" className="font-semibold">Is your name wrong?</h2>
        {cert.nameCorrection ? (
          <p role="status" className="mt-2 text-sm">Correction to “{cert.nameCorrection.requestedName}”: <strong>{cert.nameCorrection.status}</strong>.</p>
        ) : used ? <p className="mt-2 text-sm text-muted">You have already used your one-time name correction.</p> : (
          <form noValidate className="mt-2 grid max-w-sm gap-2" onSubmit={async (e) => {
            e.preventDefault();
            setError("");
            try { await requestNameCorrection(cert.id, name); toast.success("Request sent for approval"); } catch (err) { setError(errorMessage(err)); }
          }}>
            <p className="text-sm text-muted">You can ask for one correction. An admin approves it.</p>
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            <Input label="Name as it should appear" value={name} onChange={(e) => setName(e.target.value)} />
            <Button type="submit" variant="secondary" className="self-start">Request correction</Button>
          </form>
        )}
      </section>
    </>
  );
}

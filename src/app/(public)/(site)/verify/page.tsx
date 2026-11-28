"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { Input } from "~/components/ui/fields";

export default function VerifyPage() {
  const router = useRouter();
  const [no, setNo] = useState("");
  return (
    <div className="max-w-xl">
      <PageTitle>Verify a certificate</PageTitle>
      <PageHeader title="Verify a certificate" description="Enter the certificate number printed on the certificate." />
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (no.trim()) router.push(`/verify/${encodeURIComponent(no.trim().toUpperCase())}`); }}>
        <Input label="Certificate number" placeholder="OA-C-XXXXXXXX" value={no} onChange={(e) => setNo(e.target.value)} />
        <Button type="submit">Verify</Button>
      </form>
    </div>
  );
}

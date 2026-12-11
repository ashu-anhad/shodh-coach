"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { Checkbox } from "~/components/ui/fields";
import { FormSection } from "~/components/ui/FormParts";
import { acceptPolicies } from "~/lib/services/auth";
import { errorMessage } from "~/lib/services/base";

/** Shown to people who signed up with Google, before anything else (FR-AUTH-06). */
export default function ConsentPage() {
  const router = useRouter();
  const [v, setV] = useState({ terms: false, privacy: false, integrity: false, marketing: false });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.checked });

  return (
    <>
      <PageTitle>Accept policies</PageTitle>
      <h1 className="text-3xl font-bold">Before you start</h1>
      <p className="mt-1 text-muted">Please read and accept our policies to use ShodhCoach.</p>
      <form className="mt-6 grid gap-4" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try { await acceptPolicies(v); router.push("/onboarding"); } catch (err) { setError(errorMessage(err)); setBusy(false); }
      }}>
        {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
        <FormSection icon="shield" tone="teal" title="Our policies" hint="All three are needed to continue">
        <Checkbox checked={v.terms} onChange={set("terms")} label={<>I accept the <Link className="underline" href="/legal/terms" target="_blank">Terms of use</Link></>} />
        <Checkbox checked={v.privacy} onChange={set("privacy")} label={<>I accept the <Link className="underline" href="/legal/privacy" target="_blank">Privacy policy</Link></>} />
        <Checkbox checked={v.integrity} onChange={set("integrity")} label={<>I accept the <Link className="underline" href="/legal/academic-integrity" target="_blank">Academic integrity policy</Link></>} />
        </FormSection>
        <FormSection icon="mail" tone="marigold" title="Emails from us">
        <Checkbox checked={v.marketing} onChange={set("marketing")} label="Send me tips, offers and news by email (optional)" />
        </FormSection>
        <div className="flex justify-end"><Button type="submit" size="lg" loading={busy}>Continue</Button></div>
      </form>
    </>
  );
}

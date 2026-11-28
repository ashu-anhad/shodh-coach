"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { Input } from "~/components/ui/fields";
import { homeFor, safeNext } from "~/config/navigation";
import { requestOtp, verifyOtp } from "~/lib/services/auth";
import { errorMessage } from "~/lib/services/base";

export default function OtpLoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<"mobile" | "code">("mobile");
  const [mobile, setMobile] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try { await fn(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <>
      <PageTitle>Log in with OTP</PageTitle>
      <h1 className="text-2xl font-semibold">Log in with a mobile OTP</h1>
      <form className="mt-6 flex flex-col gap-4" noValidate onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          if (step === "mobile") { await requestOtp(mobile); setStep("code"); }
          else { const user = await verifyOtp(mobile, code); router.push(safeNext(new URLSearchParams(window.location.search).get("next"), homeFor(user))); }
        });
      }}>
        {error && <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
        <Input label="Mobile number" inputMode="numeric" autoComplete="tel-national" placeholder="10-digit number" value={mobile} onChange={(e) => setMobile(e.target.value)} disabled={step === "code"} />
        {step === "code" && (
          <>
            <p role="status" className="text-sm text-muted">If an account uses this number, we have sent it a 6-digit code. It is valid for 5 minutes.</p>
            <Input label="6-digit code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} hint="Prototype: the SMS is in the mock mailbox." />
            <Link href="/dev/mailbox" className="text-sm underline">Open the mock mailbox</Link>
          </>
        )}
        <Button type="submit" size="lg" fullWidth loading={busy}>{step === "mobile" ? "Send OTP" : "Verify and log in"}</Button>
        {step === "code" && <Button type="button" variant="ghost" onClick={() => { setStep("mobile"); setCode(""); setError(""); }}>Use a different number</Button>}
      </form>
      <p className="mt-6 text-center text-sm"><Link href="/login" className="underline">Log in with email instead</Link></p>
    </>
  );
}

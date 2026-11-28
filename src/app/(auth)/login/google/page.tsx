"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { Input } from "~/components/ui/fields";
import { homeFor, safeNext } from "~/config/navigation";
import { loginWithGoogle } from "~/lib/services/auth";
import { errorMessage } from "~/lib/services/base";

const ACCOUNTS = [
  { sub: "g-priya", name: "Priya Menon", email: "priya@demo.oneacademy.in", note: "Existing learner" },
  { sub: "g-new", name: "Neha Kulkarni", email: "neha.kulkarni@example.in", note: "New to One Academy" },
];

/** Stand-in for the Google account chooser. The real button redirects to Google. */
export default function GoogleLoginPage() {
  const router = useRouter();
  const [other, setOther] = useState({ name: "", email: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function pick(profile: { sub: string; name: string; email: string }) {
    setBusy(true);
    setError("");
    try {
      const { user, isNew } = await loginWithGoogle(profile);
      router.push(isNew ? "/onboarding/consent" : safeNext(new URLSearchParams(window.location.search).get("next"), homeFor(user)));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <>
      <PageTitle>Continue with Google</PageTitle>
      <h1 className="text-2xl font-semibold">Choose a Google account</h1>
      <p className="mt-1 text-sm text-muted">Prototype screen. The real sign-in opens Google.</p>
      {error && <p role="alert" className="mt-4 rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
      <ul className="mt-4 divide-y divide-neutral-200 rounded-md border border-neutral-200">
        {ACCOUNTS.map((a) => (
          <li key={a.sub}>
            <button type="button" disabled={busy} onClick={() => void pick(a)} className="flex min-h-tap w-full flex-col px-4 py-3 text-left hover:bg-neutral-50">
              <span className="font-medium">{a.name}</span><span className="text-sm text-muted">{a.email} · {a.note}</span>
            </button>
          </li>
        ))}
      </ul>
      <form className="mt-6 grid gap-3" onSubmit={(e) => { e.preventDefault(); void pick({ sub: `g-${other.email}`, ...other }); }}>
        <h2 className="font-semibold">Use another account</h2>
        <Input label="Name" value={other.name} onChange={(e) => setOther({ ...other, name: e.target.value })} />
        <Input label="Email" type="email" value={other.email} onChange={(e) => setOther({ ...other, email: e.target.value })} />
        <Button type="submit" variant="secondary" disabled={busy || !other.name || !other.email}>Continue</Button>
      </form>
      <p className="mt-6 text-center text-sm"><Link href="/login" className="underline">Back to log in</Link></p>
    </>
  );
}

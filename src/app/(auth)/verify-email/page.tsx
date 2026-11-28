"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";

import { PageTitle } from "~/components/layout/PageTitle";
import { Spinner } from "~/components/ui/Spinner";
import { Button } from "~/components/ui/Button";
import { useCurrentUser } from "~/lib/hooks";
import { resendVerification, verifyEmail } from "~/lib/services/auth";
import { errorMessage } from "~/lib/services/base";

function Verify() {
  const token = useSearchParams().get("token");
  const { user } = useCurrentUser();
  const [state, setState] = useState<"checking" | "ok" | "error" | "none">(token ? "checking" : "none");
  const [message, setMessage] = useState("");
  const [resent, setResent] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true; // a token works once; Strict Mode runs effects twice in development
    verifyEmail(token).then(() => setState("ok"), (e) => { setMessage(errorMessage(e)); setState("error"); });
  }, [token]);

  if (state === "checking") return <Spinner label="Verifying your email" />;
  if (state === "ok") return <div role="status" className="grid gap-3"><p className="text-lg font-semibold text-success">Your email is verified.</p><Button href={user ? "/dashboard" : "/login"}>{user ? "Go to My Learning" : "Log in"}</Button></div>;
  return (
    <div className="grid gap-3">
      {state === "error" ? <p role="alert" className="text-danger">{message}</p> : <p>Open the link in your verification email to confirm your address.</p>}
      {user && !user.emailVerified && (
        resent ? <p role="status">A new link was sent to {user.email}. Prototype: see the <Link className="underline" href="/dev/mailbox">mock mailbox</Link>.</p>
          : <Button variant="secondary" onClick={async () => { await resendVerification(user.email); setResent(true); }}>Send a new link to {user.email}</Button>
      )}
      {!user && <Link className="underline" href="/login">Log in to request a new link</Link>}
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <>
      <PageTitle>Verify email</PageTitle>
      <h1 className="mb-6 text-2xl font-semibold">Verify your email</h1>
      <Suspense fallback={null}><Verify /></Suspense>
    </>
  );
}

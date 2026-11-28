"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { GOOGLE_ERRORS, GoogleButton } from "~/components/auth/GoogleButton";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { FormField } from "~/components/ui/FormField";
import { Input } from "~/components/ui/fields";
import { homeFor, safeNext } from "~/config/navigation";
import { API_MODE } from "~/lib/api/mode";
import { DEMO_ACCOUNTS, DEMO_GROUPS, DEMO_PASSWORD } from "~/data/people";
import { useAppState } from "~/lib/hooks";
import { login } from "~/lib/services/auth";
import { errorMessage } from "~/lib/services/base";

const schema = z.object({ email: z.email("Enter a valid email address."), password: z.string().min(1, "Enter your password.") });
type Values = z.infer<typeof schema>;

export default function LoginPage() {
  const router = useRouter();
  const users = useAppState((s) => s.users);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: "", password: "" } });

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("error");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the reason Google sign-in failed is only known in the browser
    if (code) setFormError(GOOGLE_ERRORS[code] ?? GOOGLE_ERRORS.google_failed);
  }, []);

  async function signIn(email: string, password: string) {
    setFormError(null);
    try {
      const user = await login(email, password);
      const next = new URLSearchParams(window.location.search).get("next");
      router.push(safeNext(next, homeFor(user)));
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  return (
    <>
      <PageTitle>Log in</PageTitle>
      <h1 className="text-2xl font-semibold">Log in</h1>
      <p className="mt-1 text-muted">Welcome back. Continue where you left off.</p>

      <form className="mt-6 flex flex-col gap-4" noValidate onSubmit={form.handleSubmit((v) => signIn(v.email, v.password))}>
        {formError && <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{formError}</p>}
        <FormField control={form.control} name="email" label="Email">{(f) => <Input type="email" autoComplete="email" {...f} />}</FormField>
        <FormField control={form.control} name="password" label="Password">{(f) => <Input type="password" autoComplete="current-password" {...f} />}</FormField>
        <Link href="/forgot-password" className="self-start text-sm text-accent-800 underline">Forgot your password?</Link>
        <Button type="submit" size="lg" fullWidth loading={form.formState.isSubmitting}>Log in</Button>
      </form>

      <div className="my-5 flex items-center gap-3 text-sm text-muted"><span className="h-px flex-1 bg-neutral-200" />or<span className="h-px flex-1 bg-neutral-200" /></div>
      <div className="flex flex-col gap-2">
        <GoogleButton />
        <Button href="/login/otp" variant="secondary" fullWidth>Log in with a mobile OTP</Button>
      </div>
      <p className="mt-6 text-center text-sm">New here? <Link href="/signup" className="font-medium text-accent-800 underline">Create an account</Link></p>

      {!API_MODE && <details className="mt-6 rounded-md border border-dashed border-neutral-300 p-3 text-sm">
        <summary className="cursor-pointer font-medium">Prototype: sign in as a demo account</summary>
        <p className="mt-2 text-muted">Password for all demo accounts: <code>{DEMO_PASSWORD}</code></p>
        {DEMO_GROUPS.map((g) => (
          <section key={g} aria-label={g} className="mt-3">
            <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{g}</h3>
            <ul className="mt-1 flex flex-col">
              {DEMO_ACCOUNTS.filter((a) => a.group === g).map((a) => {
                const account = users.find((u) => u.id === a.id);
                return account ? (
                  <li key={a.id}>
                    <button type="button" className="min-h-tap w-full rounded-md px-2 py-1 text-left text-accent-800 hover:bg-neutral-100" onClick={() => signIn(account.email, DEMO_PASSWORD)}>
                      {a.label}<span className="block text-xs text-muted">{account.email}</span>
                    </button>
                  </li>
                ) : null;
              })}
            </ul>
          </section>
        ))}
      </details>}
    </>
  );
}

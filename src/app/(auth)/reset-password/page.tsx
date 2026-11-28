"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { FormField } from "~/components/ui/FormField";
import { Input } from "~/components/ui/fields";
import { passwordProblem, passwordStrength } from "~/lib/password";
import { errorMessage } from "~/lib/services/base";
import { resetPassword } from "~/lib/services/auth";

const schema = z
  .object({ password: z.string().min(1, "Choose a password."), confirm: z.string().min(1, "Repeat the password.") })
  .superRefine((v, ctx) => {
    const problem = passwordProblem(v.password);
    if (problem) ctx.addIssue({ code: "custom", path: ["password"], message: problem });
    if (v.confirm && v.confirm !== v.password) ctx.addIssue({ code: "custom", path: ["confirm"], message: "The passwords do not match." });
  });

const STRENGTH = ["", "Weak", "Fair", "Good", "Strong"];

function ResetForm() {
  const token = useSearchParams().get("token") ?? "";
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { password: "", confirm: "" } });
  const password = useWatch({ control: form.control, name: "password" });

  if (!token) return <p role="alert">This link is missing its token. <Link className="underline" href="/forgot-password">Request a new link</Link>.</p>;
  if (done) {
    return (
      <div role="status" className="grid gap-3"><p>Your password was changed.</p><Button href="/login">Log in</Button></div>
    );
  }
  return (
    <form noValidate className="flex flex-col gap-4" onSubmit={form.handleSubmit(async (v) => { setError(null); try { await resetPassword(token, v.password); setDone(true); } catch (e) { setError(errorMessage(e)); } })}>
      {error && <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error} <Link className="underline" href="/forgot-password">Request a new link</Link></p>}
      <FormField control={form.control} name="password" label="New password" hint="At least 10 characters.">{(f) => <Input type="password" autoComplete="new-password" {...f} />}</FormField>
      {password && <p className="text-sm text-muted" aria-live="polite">Strength: {STRENGTH[passwordStrength(password)]}</p>}
      <FormField control={form.control} name="confirm" label="Repeat new password">{(f) => <Input type="password" autoComplete="new-password" {...f} />}</FormField>
      <Button type="submit" size="lg" fullWidth loading={form.formState.isSubmitting}>Change password</Button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <>
      <PageTitle>Reset password</PageTitle>
      <h1 className="mb-6 text-2xl font-semibold">Choose a new password</h1>
      <Suspense fallback={null}><ResetForm /></Suspense>
    </>
  );
}

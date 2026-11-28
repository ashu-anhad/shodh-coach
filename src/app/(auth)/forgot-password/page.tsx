"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { FormField } from "~/components/ui/FormField";
import { Input } from "~/components/ui/fields";
import { forgotPassword } from "~/lib/services/auth";

const schema = z.object({ email: z.email("Enter a valid email address.") });

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { email: "" } });
  return (
    <>
      <PageTitle>Forgot password</PageTitle>
      <h1 className="text-2xl font-semibold">Forgot your password?</h1>
      {sent ? (
        <div role="status" className="mt-4 grid gap-3">
          <p>If an account uses that email, we have sent a link to reset the password. It works for 1 hour.</p>
          <p className="text-sm text-muted">Prototype: the email is in the <Link className="underline" href="/dev/mailbox">mock mailbox</Link>.</p>
        </div>
      ) : (
        <form noValidate className="mt-6 flex flex-col gap-4" onSubmit={form.handleSubmit(async (v) => { await forgotPassword(v.email); setSent(true); })}>
          <p className="text-muted">Enter your email and we will send you a link to choose a new password.</p>
          <FormField control={form.control} name="email" label="Email">{(f) => <Input type="email" autoComplete="email" {...f} />}</FormField>
          <Button type="submit" size="lg" fullWidth loading={form.formState.isSubmitting}>Send reset link</Button>
        </form>
      )}
      <p className="mt-6 text-center text-sm"><Link href="/login" className="underline">Back to log in</Link></p>
    </>
  );
}

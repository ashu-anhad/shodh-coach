"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { GoogleButton } from "~/components/auth/GoogleButton";
import { PageTitle } from "~/components/layout/PageTitle";
import { Icon } from "~/components/layout/Icon";
import { Button } from "~/components/ui/Button";
import { FormField } from "~/components/ui/FormField";
import { Checkbox, Input } from "~/components/ui/fields";
import { passwordProblem, passwordStrength } from "~/lib/password";
import { signup } from "~/lib/services/auth";
import { errorMessage } from "~/lib/services/base";

const mustBeTrue = (message: string) => z.boolean().refine((v) => v, message);
const schema = z
  .object({
    fullName: z.string().trim().min(1, "Enter your full name."),
    email: z.email("Enter a valid email address."),
    password: z.string().min(1, "Choose a password."),
    acceptTerms: mustBeTrue("Accept the Terms of Use to continue."),
    acceptPrivacy: mustBeTrue("Accept the Privacy Policy to continue."),
    acceptIntegrity: mustBeTrue("Accept the Academic Integrity Policy to continue."),
    marketingOptIn: z.boolean(),
  })
  .superRefine((v, ctx) => {
    const problem = passwordProblem(v.password, v.email);
    if (problem) ctx.addIssue({ code: "custom", path: ["password"], message: problem });
  });
type Values = z.infer<typeof schema>;

const STRENGTH = ["", "Weak", "Fair", "Good", "Strong"];

export default function SignupPage() {
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { fullName: "", email: "", password: "", acceptTerms: false, acceptPrivacy: false, acceptIntegrity: false, marketingOptIn: false },
  });
  const password = useWatch({ control: form.control, name: "password" });
  const strength = passwordStrength(password);

  async function onSubmit(values: Values) {
    setFormError(null);
    try {
      await signup(values);
      setDone(true);
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  if (done) {
    return (
      <>
        <PageTitle>Check your email</PageTitle>
        <h1 className="text-2xl font-semibold">Check your email to verify your account</h1>
        <p className="mt-2 text-muted">We sent a link to <strong>{form.getValues("email")}</strong>. You can start now and verify later, but you need a verified email to buy a course.</p>
        <p className="mt-3 rounded-md bg-neutral-100 p-3 text-sm">This is a prototype, so no real email was sent. <Link href="/dev/mailbox" className="font-medium text-accent-800 underline">Open the mock mailbox</Link> to find your verification link.</p>
        <Button href="/onboarding" size="lg" fullWidth className="mt-6">Continue</Button>
      </>
    );
  }

  return (
    <>
      <PageTitle>Create your account</PageTitle>
      <h1 className="text-2xl font-semibold">Create your account</h1>
      <p className="mt-1 text-muted">Free to join. Tell us about your PhD next so we can show you the right stage.</p>

      <form className="mt-6 flex flex-col gap-4" noValidate onSubmit={form.handleSubmit(onSubmit)}>
        {formError && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{formError}</p>}
        <FormField control={form.control} name="fullName" label="Full name">{(f) => <Input autoComplete="name" {...f} />}</FormField>
        <FormField control={form.control} name="email" label="Email">{(f) => <Input type="email" autoComplete="email" {...f} />}</FormField>
        <FormField control={form.control} name="password" label="Password" hint="At least 10 characters. Avoid common passwords.">
          {(f) => <Input type="password" autoComplete="new-password" {...f} />}
        </FormField>
        {password && (
          <p className="-mt-2 text-sm" aria-live="polite">
            Strength: <strong>{STRENGTH[strength]}</strong>
            <span className="ml-2 inline-flex gap-1 align-middle" aria-hidden="true">
              {[1, 2, 3, 4].map((n) => <span key={n} className={`h-1.5 w-8 rounded-full ${n <= strength ? "bg-accent" : "bg-neutral-200"}`} />)}
            </span>
          </p>
        )}

        <fieldset className="flex flex-col gap-3 rounded-2xl border border-accent-100 bg-accent-50 p-4">
          <legend className="flex items-center gap-2 rounded-full bg-white px-2.5 py-0.5 text-sm font-semibold text-accent-800 ring-1 ring-accent-100"><Icon name="shield" className="size-4" />Policies</legend>
          <FormField control={form.control} name="acceptTerms" label="Terms">
            {(f) => <Checkbox name={f.name} label={<>I accept the <Link href="/legal/terms" target="_blank" className="text-accent-800 underline">Terms of Use</Link></>} error={f.error} checked={f.value} onChange={(e) => f.onChange(e.target.checked)} onBlur={f.onBlur} />}
          </FormField>
          <FormField control={form.control} name="acceptPrivacy" label="Privacy">
            {(f) => <Checkbox name={f.name} label={<>I accept the <Link href="/legal/privacy" target="_blank" className="text-accent-800 underline">Privacy Policy</Link></>} error={f.error} checked={f.value} onChange={(e) => f.onChange(e.target.checked)} onBlur={f.onBlur} />}
          </FormField>
          <FormField control={form.control} name="acceptIntegrity" label="Integrity">
            {(f) => <Checkbox name={f.name} label={<>I accept the <Link href="/legal/academic-integrity" target="_blank" className="text-accent-800 underline">Academic Integrity Policy</Link>: I will use ShodhCoach to learn, not to have my work written for me</>} error={f.error} checked={f.value} onChange={(e) => f.onChange(e.target.checked)} onBlur={f.onBlur} />}
          </FormField>
        </fieldset>
        <FormField control={form.control} name="marketingOptIn" label="Marketing">
          {(f) => <Checkbox name={f.name} label="Send me research tips and offers (optional)" checked={f.value} onChange={(e) => f.onChange(e.target.checked)} onBlur={f.onBlur} />}
        </FormField>

        <Button type="submit" size="lg" fullWidth loading={form.formState.isSubmitting}>Create account</Button>
      </form>
      <div className="my-5 flex items-center gap-3 text-sm text-muted"><span className="h-px flex-1 bg-neutral-200" />or<span className="h-px flex-1 bg-neutral-200" /></div>
      <GoogleButton />
      <p className="mt-6 text-center text-sm">Already have an account? <Link href="/login" className="font-medium text-accent-800 underline">Log in</Link></p>
    </>
  );
}

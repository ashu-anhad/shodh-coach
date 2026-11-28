"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { FormField } from "~/components/ui/FormField";
import { Input, Textarea } from "~/components/ui/fields";
import { site } from "~/config/site";
import { submitContact, submitInstitutionalEnquiry } from "~/lib/services/leads";
import { errorMessage } from "~/lib/services/base";

const base = { name: z.string().min(2, "Enter your name."), email: z.email("Enter a valid email address."), message: z.string().min(10, "Tell us a little more (at least 10 characters).") };
const generalSchema = z.object(base);
const instSchema = z.object({ ...base, institution: z.string().min(2, "Enter your institution.") });

function General() {
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");
  const form = useForm<z.infer<typeof generalSchema>>({ resolver: zodResolver(generalSchema), defaultValues: { name: "", email: "", message: "" } });
  if (done) return <p role="status" className="rounded-md bg-success-50 p-4">Thanks. We will reply within 2 working days.</p>;
  return (
    <form noValidate className="grid gap-4" onSubmit={form.handleSubmit(async (v) => { setErr(""); try { await submitContact(v); setDone(true); } catch (e) { setErr(errorMessage(e)); } })}>
      {err && <p role="alert" className="text-danger">{err}</p>}
      <FormField control={form.control} name="name" label="Your name">{(f) => <Input autoComplete="name" {...f} />}</FormField>
      <FormField control={form.control} name="email" label="Email">{(f) => <Input type="email" autoComplete="email" {...f} />}</FormField>
      <FormField control={form.control} name="message" label="How can we help?">{(f) => <Textarea {...f} />}</FormField>
      <Button type="submit" loading={form.formState.isSubmitting}>Send message</Button>
    </form>
  );
}

function Institutional() {
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");
  const form = useForm<z.infer<typeof instSchema>>({ resolver: zodResolver(instSchema), defaultValues: { name: "", email: "", institution: "", message: "" } });
  if (done) return <p role="status" className="rounded-md bg-success-50 p-4">Thanks. Our partnerships team will contact you.</p>;
  return (
    <form noValidate className="grid gap-4" onSubmit={form.handleSubmit(async (v) => { setErr(""); try { await submitInstitutionalEnquiry(v); setDone(true); } catch (e) { setErr(errorMessage(e)); } })}>
      {err && <p role="alert" className="text-danger">{err}</p>}
      <FormField control={form.control} name="name" label="Your name">{(f) => <Input autoComplete="name" {...f} />}</FormField>
      <FormField control={form.control} name="email" label="Work email">{(f) => <Input type="email" autoComplete="email" {...f} />}</FormField>
      <FormField control={form.control} name="institution" label="Institution">{(f) => <Input autoComplete="organization" {...f} />}</FormField>
      <FormField control={form.control} name="message" label="What do you need? (scholars, courses, timeline)">{(f) => <Textarea {...f} />}</FormField>
      <Button type="submit" loading={form.formState.isSubmitting}>Send enquiry</Button>
    </form>
  );
}

export default function ContactPage() {
  return (
    <>
      <PageTitle>Contact</PageTitle>
      <PageHeader title="Contact us" description={`Write to ${site.supportEmail ?? "support"} or use a form below.`} />
      <div className="grid gap-10 md:grid-cols-2">
        <section aria-labelledby="gen"><h2 id="gen" className="mb-3 text-xl font-semibold">General question</h2><General /></section>
        <section aria-labelledby="inst"><h2 id="inst" className="mb-3 text-xl font-semibold">For universities and institutions</h2><Institutional /></section>
      </div>
    </>
  );
}

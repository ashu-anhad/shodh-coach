"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { Input, Select, Textarea } from "~/components/ui/fields";
import { errorMessage } from "~/lib/services/base";
import { createTicket, TICKET_CATEGORY } from "~/lib/services/tickets";
import { toast } from "~/lib/toast";
import type { TicketCategory } from "~/lib/types";

export default function NewTicketPage() {
  const router = useRouter();
  const [category, setCategory] = useState<TicketCategory>("payment");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <>
      <PageTitle>New ticket</PageTitle>
      <PageHeader title="New support ticket" description="We reply within 1 working day. For study questions, use Doubts instead." />
      <form noValidate className="grid max-w-2xl gap-4" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try { const t = await createTicket({ category, subject, message }); toast.success(`Ticket ${t.ticketNo} created`); router.push(`/tickets/${t.ticketNo}`); } catch (err) { setError(errorMessage(err)); setBusy(false); }
      }}>
        {error && <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
        <Select label="What is it about?" value={category} onChange={(e) => setCategory(e.target.value as TicketCategory)} options={Object.entries(TICKET_CATEGORY).map(([value, label]) => ({ value, label }))} />
        <Input label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
        <Textarea label="What happened?" hint="Include the order number or course name if it helps." rows={6} value={message} onChange={(e) => setMessage(e.target.value)} />
        <Button type="submit" size="lg" loading={busy} className="self-start">Submit ticket</Button>
      </form>
    </>
  );
}

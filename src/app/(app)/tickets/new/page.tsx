"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import type { IconName } from "~/components/layout/Icon";
import { Input, Textarea } from "~/components/ui/fields";
import { ChoiceCards, FormSection } from "~/components/ui/FormParts";
import { errorMessage } from "~/lib/services/base";
import { createTicket, TICKET_CATEGORY } from "~/lib/services/tickets";
import { toast } from "~/lib/toast";
import type { TicketCategory } from "~/lib/types";

const CATEGORY_ICON: Record<TicketCategory, IconName> = { payment: "receipt", access: "lock", technical: "settings", account: "user", other: "help" };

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
      <form noValidate className="grid max-w-3xl gap-4" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try { const t = await createTicket({ category, subject, message }); toast.success(`Ticket ${t.ticketNo} created`); router.push(`/tickets/${t.ticketNo}`); } catch (err) { setError(errorMessage(err)); setBusy(false); }
      }}>
        {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
        <FormSection icon="help" tone="teal" title="What is it about?">
          <ChoiceCards legend="What is it about?" hideLegend name="ticket-category" columns={3} compact value={category} onChange={setCategory}
            options={(Object.entries(TICKET_CATEGORY) as [TicketCategory, string][]).map(([value, label]) => ({ value, label, icon: CATEGORY_ICON[value] }))} />
        </FormSection>
        <FormSection icon="chat" tone="marigold" title="Tell us more">
          <Input label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
          <Textarea label="What happened?" hint="Include the order number or course name if it helps." rows={6} value={message} onChange={(e) => setMessage(e.target.value)} />
        </FormSection>
        <div className="flex justify-end"><Button type="submit" size="lg" loading={busy}>Submit ticket</Button></div>
      </form>
    </>
  );
}

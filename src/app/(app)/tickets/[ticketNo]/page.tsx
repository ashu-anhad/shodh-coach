"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { NotFoundPage } from "~/components/layout/ErrorPages";
import { PageTitle } from "~/components/layout/PageTitle";
import { TICKET_STATUS } from "~/components/support/status";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Textarea } from "~/components/ui/fields";
import { API_MODE } from "~/lib/api/mode";
import { formatDateTime } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { errorMessage } from "~/lib/services/base";
import { closeTicket, replyToTicket, staffReplyTicket, TICKET_CATEGORY } from "~/lib/services/tickets";

export default function TicketPage() {
  const { ticketNo } = useParams<{ ticketNo: string }>();
  const { user } = useCurrentUser();
  const ticket = useAppState((s) => s.tickets.find((t) => t.ticketNo === ticketNo && t.userId === user?.id));
  const [reply, setReply] = useState("");
  const [staff, setStaff] = useState("");
  const [error, setError] = useState("");
  if (!ticket) return <NotFoundPage />;
  const zone = user?.timeZone ?? "Asia/Kolkata";
  const closed = ticket.status === "closed";

  return (
    <>
      <PageTitle>{`${ticket.ticketNo} ${ticket.subject}`}</PageTitle>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted"><Link href="/tickets" className="underline">Support</Link></nav>
      <div className="flex flex-wrap items-center gap-2"><h1 className="text-2xl font-semibold">{ticket.subject}</h1><Badge tone={TICKET_STATUS[ticket.status].tone}>{TICKET_STATUS[ticket.status].label}</Badge></div>
      <p className="mt-1 text-sm text-muted">{ticket.ticketNo} · {TICKET_CATEGORY[ticket.category]} · opened {formatDateTime(ticket.createdAt, "datetime", zone)}</p>

      <section aria-label="Conversation" className="mt-4 grid max-w-3xl gap-3">
        {ticket.messages.map((m) => (
          <div key={m.id} className={`rounded-lg border p-4 ${m.role === "staff" ? "border-accent-200 bg-accent-50" : "border-neutral-200 bg-white"}`}>
            <p className="font-medium">{m.role === "staff" ? m.byName : "You"} <span className="text-sm font-normal text-muted">· {formatDateTime(m.createdAt, "datetime", zone)}</span></p>
            <p className="mt-1 whitespace-pre-line">{m.text}</p>
          </div>
        ))}
      </section>

      {closed ? <p className="mt-4 text-muted" role="status">This ticket is closed. <Link className="underline" href="/tickets/new">Open a new ticket</Link> if you need more help.</p> : (
        <form noValidate className="mt-6 grid max-w-3xl gap-2" onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          try { await replyToTicket(ticket.id, reply); setReply(""); } catch (err) { setError(errorMessage(err)); }
        }}>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <Textarea label="Reply" rows={3} value={reply} onChange={(e) => setReply(e.target.value)} />
          <div className="flex gap-2"><Button type="submit" variant="secondary">Send reply</Button><Button type="button" variant="ghost" onClick={() => closeTicket(ticket.id)}>Close ticket</Button></div>
        </form>
      )}

      {!closed && !API_MODE && (
        <details className="mt-8 max-w-3xl rounded-md border border-dashed border-neutral-300 p-3 text-sm">
          <summary className="cursor-pointer font-medium">Prototype: reply as support</summary>
          <p className="mt-1 text-muted">The agent screen, with internal notes and canned replies, is in the admin area (round 7).</p>
          <Textarea label="Agent reply" rows={3} value={staff} onChange={(e) => setStaff(e.target.value)} />
          <div className="mt-2 flex gap-2">
            <Button size="sm" onClick={async () => { await staffReplyTicket(ticket.id, "u-support", staff || "Thanks for getting in touch. We are looking into this and will update you shortly.", "pending"); setStaff(""); }}>Reply and wait for learner</Button>
            <Button size="sm" variant="secondary" onClick={async () => { await staffReplyTicket(ticket.id, "u-support", staff || "This is now fixed. Let us know if anything is still wrong.", "resolved"); setStaff(""); }}>Reply and resolve</Button>
          </div>
        </details>
      )}
    </>
  );
}

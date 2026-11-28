"use client";

import Link from "next/link";

import { Icon } from "~/components/layout/Icon";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { Card } from "~/components/ui/Card";
import { EmptyState } from "~/components/ui/EmptyState";
import { API_MODE } from "~/lib/api/mode";
import { formatDateTime } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import { useServerOutbox } from "~/lib/api/outbox";
import type { MailMessage } from "~/lib/types";

/** Prototype only: every email and SMS the app would send lands here instead. */
export default function MailboxPage() {
  const local = useAppState((s) => s.mailbox);
  const server = useServerOutbox();
  const mail: MailMessage[] = API_MODE ? server : local;
  return (
    <main id="main" className="mx-auto w-full max-w-3xl px-4 py-8">
      <PageTitle>Mock mailbox</PageTitle>
      <PageHeader
        title="Mock mailbox"
        description="The prototype sends no real email or SMS. Everything it would send appears here, newest first."
        actions={<Button href="/" variant="secondary">Back to the site</Button>}
      />
      {mail.length === 0 ? (
        <EmptyState title="No messages yet" description="Sign up, request a password reset or an OTP, and the message appears here." />
      ) : (
        <ul className="flex flex-col gap-3">
          {mail.map((m) => (
            <li key={m.id}>
              <Card>
                <p className="flex items-center gap-2 text-sm text-muted"><Icon name="mail" className="size-4" /> To: {m.to} · {formatDateTime(m.createdAt)}</p>
                <h2 className="mt-1 font-sans text-base font-semibold">{m.subject}</h2>
                <p className="mt-2 text-sm whitespace-pre-line">{m.body}</p>
                {m.link && <Link href={m.link} className="mt-3 inline-block font-medium text-accent-800 underline">Open the link in the email</Link>}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

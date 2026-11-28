"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";

import { PayModal } from "~/components/commerce/PayModal";
import { NotFoundPage } from "~/components/layout/ErrorPages";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { FilePicker } from "~/components/support/FilePicker";
import { Button } from "~/components/ui/Button";
import { Checkbox, Textarea } from "~/components/ui/fields";
import { formatDateTime, formatPaise } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { errorMessage } from "~/lib/services/base";
import type { UploadedFile } from "~/lib/services/doubts";
import { bookMentoring, CANCEL_FREE_HOURS, creditsLeft, memberDiscountPct, priceFor, slotsFor } from "~/lib/services/mentoring";
import { useNow } from "~/lib/useNow";
import type { Order } from "~/lib/types";

function Book() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const { user } = useCurrentUser();
  const app = useAppState((s) => s);
  const now = useNow(60_000);
  const mentor = app.mentors.find((m) => m.userId === id);
  const mentorUser = app.users.find((u) => u.id === id);
  const start = params.get("start") ?? "";
  const duration: 30 | 60 = params.get("d") === "60" ? 60 : 30;

  const [agenda, setAgenda] = useState("");
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [integrity, setIntegrity] = useState(false);
  const [useCredit, setUseCredit] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [order, setOrder] = useState<Order | null>(null);

  const stillFree = useMemo(() => (mentor && now !== null ? slotsFor(app, mentor, new Date(now), duration).some((s) => s.start === start) : true), [app, mentor, duration, start, now]);
  const when = new Date(now ?? 0);
  if (!mentor || !mentorUser) return <NotFoundPage />;

  const credit = user && now !== null ? creditsLeft(app, user.id, when) : 0;
  const discount = user && now !== null ? memberDiscountPct(app, user.id, when) : 0;
  const price = priceFor(mentor, duration, discount);
  const usingCredit = credit > 0 && useCredit;
  const zone = user?.timeZone ?? "Asia/Kolkata";

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await bookMentoring({ mentorId: id, start, durationMin: duration, agenda, files, acceptIntegrity: integrity, useCredit: usingCredit });
      if (result.order) setOrder(result.order);
      else router.push("/mentoring?booked=1");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (!start) return <NotFoundPage />;
  return (
    <>
      <PageTitle>Book a session</PageTitle>
      <PageHeader title={`Book ${mentorUser.fullName}`} description={mentor.headline} />
      <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
        <form noValidate className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          {!stillFree && <p role="alert" className="rounded-md bg-warning-50 p-3 text-sm">This time may have been taken. <Link className="underline" href={`/mentors/${id}`}>Pick another slot</Link>.</p>}
          {error && <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
          <div role="note" className="rounded-md border border-accent-200 bg-accent-50 p-3 text-sm"><strong>Academic integrity.</strong> Your mentor will guide you, explain methods and review your drafts. They will not write, rewrite or analyse your work for you.</div>
          <Textarea label="What do you want to cover?" hint="A few sentences help your mentor prepare." rows={5} value={agenda} onChange={(e) => setAgenda(e.target.value)} />
          <FilePicker files={files} onChange={setFiles} />
          <Checkbox checked={integrity} onChange={(e) => setIntegrity(e.target.checked)} label="I understand that mentors guide and review my work but do not do it for me." />
          <Button type="submit" size="lg" loading={busy} className="self-start">{usingCredit ? "Book with my included session" : `Continue to payment · ${formatPaise(price)}`}</Button>
        </form>

        <aside aria-label="Booking summary" className="h-fit rounded-xl border border-neutral-200 bg-white p-4 text-sm">
          <h2 className="text-lg font-semibold">Your session</h2>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="text-muted">Mentor</dt><dd>{mentorUser.fullName}</dd>
            <dt className="text-muted">When</dt><dd>{formatDateTime(start, "datetime", zone)}</dd>
            <dt className="text-muted">Length</dt><dd>{duration} minutes</dd>
            <dt className="text-muted">Price</dt><dd>{usingCredit ? "Included in your plan" : formatPaise(price)}{discount > 0 && !usingCredit && <span className="text-success"> ({discount}% member discount)</span>}</dd>
          </dl>
          {credit > 0 && <div className="mt-3"><Checkbox checked={useCredit} onChange={(e) => setUseCredit(e.target.checked)} label={`Use my included session (${credit} left this month)`} /></div>}
          <p className="mt-3 text-muted">Cancel or reschedule free until {CANCEL_FREE_HOURS} hours before. Later cancellations are not refunded. A meeting link appears on your Mentoring page.</p>
        </aside>
      </div>
      {order && <PayModal order={order} open onClose={() => router.push("/mentoring")} onDone={() => router.push("/mentoring?booked=1")} />}
    </>
  );
}

export default function BookPage() {
  return <Suspense fallback={null}><Book /></Suspense>;
}

"use client";

import Link from "next/link";
import { useParams } from "next/navigation";

import { NotFoundPage } from "~/components/layout/ErrorPages";
import { PageTitle } from "~/components/layout/PageTitle";
import { useAppState } from "~/lib/hooks";
import { formatDateTime } from "~/lib/format";

export default function LegalPage() {
  const { page } = useParams<{ page: string }>();
  const pages = useAppState((s) => s.siteContent.pages).filter((l) => l.published);
  const doc = pages.find((l) => l.slug === page);
  if (!doc) return <NotFoundPage />;
  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle>{doc.title}</PageTitle>
      <h1 className="text-3xl font-semibold">{doc.title}</h1>
      <p className="mt-1 text-sm text-muted">Last updated {formatDateTime(doc.updated, "date")}</p>
      <p role="note" className="mt-4 rounded-md bg-warning-50 p-3 text-sm">Draft text, pending legal review. It will be replaced before launch.</p>
      {doc.sections.map((s) => (
        <section key={s.heading} className="mt-6"><h2 className="text-xl font-semibold">{s.heading}</h2><p className="mt-2">{s.body}</p></section>
      ))}
      <nav aria-label="Other policies" className="mt-10 flex flex-wrap gap-3 text-sm">
        {pages.filter((l) => l.slug !== doc.slug).map((l) => <Link key={l.slug} href={`/legal/${l.slug}`} className="underline">{l.title}</Link>)}
      </nav>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Input } from "~/components/ui/fields";
import { Button } from "~/components/ui/Button";
import { useAppState } from "~/lib/hooks";
import { rank } from "~/lib/search";
import { SectionHeading } from "~/components/ui/Section";

export default function HelpPage() {
  const articles = useAppState((s) => s.helpArticles);
  const [q, setQ] = useState("");
  const results = useMemo(() => (q.trim() ? rank(articles, q, (a) => [{ text: a.title, weight: 3 }, { text: a.category, weight: 1 }, { text: a.body, weight: 0.5 }]) : articles), [articles, q]);
  const groups = useMemo(() => [...new Set(results.map((a) => a.category))], [results]);
  return (
    <>
      <PageTitle>Help centre</PageTitle>
      <PageHeader title="Help centre" description="Answers to common questions about courses, payments and your account." />
      <div className="mb-6 max-w-lg"><Input label="Search help articles" type="search" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <p role="status" className="sr-only">{results.length} articles</p>
      {results.length === 0 && <p className="text-muted">No articles match. Try different words, or <Link className="underline" href="/contact">contact us</Link>.</p>}
      <div className="grid gap-8">
        {groups.map((g) => (
          <section key={g} aria-labelledby={`c-${g}`}><SectionHeading id={`c-${g}`} icon="help" tone="teal" title={<>{g}</>} className="mb-4" />
            <ul className="grid gap-1">{results.filter((a) => a.category === g).map((a) => <li key={a.id}><Link href={`/help/${a.slug}`} className="inline-flex min-h-tap items-center underline">{a.title}</Link></li>)}</ul></section>
        ))}
      </div>
      <p className="mt-10 text-muted">Cannot find it? <Button variant="secondary" href="/contact">Contact support</Button></p>
    </>
  );
}

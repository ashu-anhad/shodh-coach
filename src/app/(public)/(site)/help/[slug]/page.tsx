"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { NotFoundPage } from "~/components/layout/ErrorPages";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { mutate } from "~/lib/store";
import { useAppState } from "~/lib/hooks";

export default function HelpArticlePage() {
  const { slug } = useParams<{ slug: string }>();
  const article = useAppState((s) => s.helpArticles.find((a) => a.slug === slug));
  const [voted, setVoted] = useState(false);
  if (!article) return <NotFoundPage />;
  const vote = (yes: boolean) => {
    setVoted(true);
    if (yes) mutate((d) => { const a = d.helpArticles.find((x) => x.id === article.id); if (a) a.helpful += 1; });
  };
  return (
    <div className="max-w-3xl">
      <PageTitle>{article.title}</PageTitle>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted"><Link href="/help" className="underline">Help centre</Link> / {article.category}</nav>
      <h1 className="text-3xl font-semibold">{article.title}</h1>
      <div className="mt-4 grid gap-3">{article.body.split("\n\n").map((p, i) => <p key={i}>{p}</p>)}</div>
      <div className="mt-8 border-t border-neutral-200 pt-4" aria-live="polite">
        {voted ? <p>Thanks for the feedback.</p> : (
          <div className="flex flex-wrap items-center gap-2"><span>Was this helpful?</span><Button size="sm" variant="secondary" onClick={() => vote(true)}>Yes</Button><Button size="sm" variant="secondary" onClick={() => vote(false)}>No</Button></div>
        )}
        {voted && <p className="mt-2 text-sm text-muted">Still need help? <Link className="underline" href="/contact">Contact us</Link>.</p>}
      </div>
    </div>
  );
}

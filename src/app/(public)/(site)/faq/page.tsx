"use client";

import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Accordion } from "~/components/ui/Accordion";
import { Button } from "~/components/ui/Button";
import { useMemo } from "react";

import { useAppState } from "~/lib/hooks";

export default function FaqPage() {
  const faqs = useAppState((s) => s.siteContent.faqs);
  const FAQ = useMemo(() => [...new Set(faqs.map((f) => f.group))].map((group) => ({ group, items: faqs.filter((f) => f.group === group) })), [faqs]);
  return (
    <>
      <PageTitle>FAQ</PageTitle>
      <PageHeader title="Frequently asked questions" />
      <div className="grid max-w-3xl gap-8">
        {FAQ.map((g, gi) => (
          <section key={g.group} aria-labelledby={`g${gi}`}>
            <h2 id={`g${gi}`} className="mb-2 text-xl font-semibold">{g.group}</h2>
            <Accordion headingLevel={3} items={g.items.map((it, i) => ({ id: `${gi}-${i}`, title: it.q, content: <p>{it.a}</p> }))} />
          </section>
        ))}
        <p>Still stuck? <Button variant="secondary" href="/help">Visit the help centre</Button> <Button variant="ghost" href="/contact">Contact us</Button></p>
      </div>
    </>
  );
}

"use client";

import { useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { Button } from "~/components/ui/Button";
import { Checkbox, Input, Select, Textarea } from "~/components/ui/fields";
import { Tabs } from "~/components/ui/Tabs";
import { useAppState } from "~/lib/hooks";
import { deleteHelpArticle, deleteTestimonial, saveHelpArticle, saveSiteContent, saveTestimonial } from "~/lib/services/admin";
import type { SiteContent } from "~/lib/types";

const Err = ({ m }: { m: string }) => (m ? <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{m}</p> : null);

function Home({ c }: { c: SiteContent }) {
  const run = useAction();
  const [hero, setHero] = useState(c.hero);
  const [banner, setBanner] = useState(c.banner);
  const [sections, setSections] = useState(c.homeSections);
  const [seo, setSeo] = useState(c.seo);
  const [error, setError] = useState("");
  return (
    <form noValidate className="grid max-w-2xl gap-4" onSubmit={async (e) => { e.preventDefault(); setError(""); await run(() => saveSiteContent({ hero, banner, homeSections: sections, seo }), "Home page saved", setError); }}>
      <Err m={error} />
      <Input label="Headline" value={hero.title} onChange={(e) => setHero({ ...hero, title: e.target.value })} />
      <Textarea label="Sub-headline" rows={3} value={hero.subtitle} onChange={(e) => setHero({ ...hero, subtitle: e.target.value })} />
      <fieldset className="grid gap-2 rounded-md border border-neutral-200 p-3"><legend className="px-1 font-medium">Announcement banner</legend>
        <Checkbox label="Show the banner above the header" checked={banner.enabled} onChange={(e) => setBanner({ ...banner, enabled: e.target.checked })} />
        <Input label="Text" value={banner.text} onChange={(e) => setBanner({ ...banner, text: e.target.value })} /><Input label="Link (optional)" value={banner.href} onChange={(e) => setBanner({ ...banner, href: e.target.value })} /></fieldset>
      <fieldset className="grid gap-1"><legend className="mb-1 font-medium">Sections shown on the home page</legend>{sections.map((s, i) => <Checkbox key={s.id} label={s.label} checked={s.enabled} onChange={(e) => setSections(sections.map((x, j) => (j === i ? { ...x, enabled: e.target.checked } : x)))} />)}</fieldset>
      <fieldset className="grid gap-2"><legend className="mb-1 font-medium">Search engines</legend><Input label="Site title" value={seo.title} onChange={(e) => setSeo({ ...seo, title: e.target.value })} /><Textarea label="Description" rows={2} hint={`${seo.description.length} of 160 characters`} value={seo.description} onChange={(e) => setSeo({ ...seo, description: e.target.value })} /></fieldset>
      <Button type="submit" className="self-start">Save home page</Button>
    </form>
  );
}

function Menu({ c }: { c: SiteContent }) {
  const run = useAction();
  const [menu, setMenu] = useState(c.menu);
  const [error, setError] = useState("");
  return (
    <form noValidate className="grid max-w-xl gap-3" onSubmit={async (e) => { e.preventDefault(); setError(""); await run(() => saveSiteContent({ menu }), "Menu saved", setError); }}>
      <Err m={error} />
      {menu.map((m, i) => (
        <div key={i} className="flex flex-wrap items-end gap-2"><Input label={`Item ${i + 1} label`} value={m.label} onChange={(e) => setMenu(menu.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} /><Input label="Link" value={m.href} onChange={(e) => setMenu(menu.map((x, j) => (j === i ? { ...x, href: e.target.value } : x)))} />
          <Button type="button" size="sm" variant="ghost" onClick={() => setMenu(menu.filter((_, j) => j !== i))}>Remove<span className="sr-only"> item {i + 1}</span></Button></div>))}
      <div className="flex gap-2"><Button type="button" variant="secondary" size="sm" onClick={() => setMenu([...menu, { label: "", href: "/" }])}>Add item</Button><Button type="submit">Save menu</Button></div>
    </form>
  );
}

function Pages({ c }: { c: SiteContent }) {
  const run = useAction();
  const [slug, setSlug] = useState(c.pages[0]?.slug ?? "");
  const page = c.pages.find((p) => p.slug === slug);
  const [draft, setDraft] = useState(page);
  const [error, setError] = useState("");
  if (!page || !draft) return null;
  const pick = (s: string) => { setSlug(s); setDraft(c.pages.find((p) => p.slug === s)); setError(""); };
  return (
    <div className="grid max-w-3xl gap-3">
      <Select label="Page" value={slug} onChange={(e) => pick(e.target.value)} options={c.pages.map((p) => ({ value: p.slug, label: p.title }))} />
      <Err m={error} />
      <Input label="Title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
      {draft.sections.map((s, i) => (
        <div key={i} className="grid gap-2 rounded-md border border-neutral-200 p-3"><Input label={`Section ${i + 1} heading`} value={s.heading} onChange={(e) => setDraft({ ...draft, sections: draft.sections.map((x, j) => (j === i ? { ...x, heading: e.target.value } : x)) })} /><Textarea label="Text" rows={3} value={s.body} onChange={(e) => setDraft({ ...draft, sections: draft.sections.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)) })} />
          <Button type="button" size="sm" variant="ghost" className="self-start" onClick={() => setDraft({ ...draft, sections: draft.sections.filter((_, j) => j !== i) })}>Remove section {i + 1}</Button></div>))}
      <Button type="button" size="sm" variant="secondary" className="self-start" onClick={() => setDraft({ ...draft, sections: [...draft.sections, { heading: "", body: "" }] })}>Add a section</Button>
      <Checkbox label="Published" checked={draft.published} onChange={(e) => setDraft({ ...draft, published: e.target.checked })} />
      <Button className="self-start" onClick={() => run(() => saveSiteContent({ pages: c.pages.map((p) => (p.slug === slug ? { ...draft, updated: new Date().toISOString() } : p)) }), "Page saved", setError)}>Save page</Button>
    </div>
  );
}

function Faqs({ c }: { c: SiteContent }) {
  const run = useAction();
  const [faqs, setFaqs] = useState(c.faqs);
  const [error, setError] = useState("");
  return (
    <div className="grid max-w-3xl gap-3"><Err m={error} />
      {faqs.map((f, i) => (
        <div key={f.id} className="grid gap-2 rounded-md border border-neutral-200 bg-white p-3">
          <div className="grid gap-2 sm:grid-cols-[12rem_1fr]"><Input label="Group" value={f.group} onChange={(e) => setFaqs(faqs.map((x, j) => (j === i ? { ...x, group: e.target.value } : x)))} /><Input label={`Question ${i + 1}`} value={f.q} onChange={(e) => setFaqs(faqs.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)))} /></div>
          <Textarea label="Answer" rows={2} value={f.a} onChange={(e) => setFaqs(faqs.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)))} />
          <Button size="sm" variant="ghost" className="self-start" onClick={() => setFaqs(faqs.filter((_, j) => j !== i))}>Remove question {i + 1}</Button></div>))}
      <div className="flex gap-2"><Button variant="secondary" size="sm" onClick={() => setFaqs([...faqs, { id: `faq-${Date.now()}`, group: faqs.at(-1)?.group ?? "General", q: "", a: "" }])}>Add a question</Button><Button onClick={() => run(() => saveSiteContent({ faqs }), "FAQs saved", setError)}>Save FAQs</Button></div>
    </div>
  );
}

function Help() {
  const articles = useAppState((s) => s.helpArticles);
  const run = useAction();
  const [id, setId] = useState("");
  const [v, setV] = useState({ title: "", category: "Account", body: "" });
  const [error, setError] = useState("");
  const edit = (a: (typeof articles)[number] | null) => { setId(a?.id ?? ""); setV({ title: a?.title ?? "", category: a?.category ?? "Account", body: a?.body ?? "" }); setError(""); };
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <ul className="grid gap-1 self-start">{articles.map((a) => <li key={a.id} className="flex items-center justify-between gap-2 rounded-md border border-neutral-200 bg-white p-2 text-sm"><span>{a.title} <span className="text-muted">({a.category})</span></span><span className="flex gap-1"><Button size="sm" variant="secondary" onClick={() => edit(a)}>Edit<span className="sr-only"> {a.title}</span></Button><Button size="sm" variant="ghost" onClick={() => run(() => deleteHelpArticle(a.id), "Article deleted")}>Delete<span className="sr-only"> {a.title}</span></Button></span></li>)}<li><Button size="sm" variant="secondary" onClick={() => edit(null)}>New article</Button></li></ul>
      <form noValidate className="grid gap-3" onSubmit={async (e) => { e.preventDefault(); const slugName = v.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""); if (await run(() => saveHelpArticle({ id: id || undefined, slug: articles.find((a) => a.id === id)?.slug ?? slugName, ...v }), "Article saved", setError)) edit(null); }}>
        <h3 className="font-semibold">{id ? "Edit article" : "New article"}</h3><Err m={error} />
        <Input label="Title" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /><Input label="Category" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} /><Textarea label="Body" rows={6} hint="Separate paragraphs with a blank line." value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} />
        <Button type="submit" className="self-start">Save article</Button></form>
    </div>
  );
}

function Testimonials() {
  const list = useAppState((s) => s.testimonials);
  const run = useAction();
  const [id, setId] = useState("");
  const [v, setV] = useState({ name: "", roleLine: "", quote: "", featured: false, consent: false });
  const [error, setError] = useState("");
  const edit = (t: (typeof list)[number] | null) => { setId(t?.id ?? ""); setV({ name: t?.name ?? "", roleLine: t?.roleLine ?? "", quote: t?.quote ?? "", featured: t?.featured ?? false, consent: t?.consent ?? false }); setError(""); };
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <ul className="grid gap-1 self-start">{list.map((t) => <li key={t.id} className="flex items-center justify-between gap-2 rounded-md border border-neutral-200 bg-white p-2 text-sm"><span>{t.name} <span className="text-muted">{t.featured ? "(shown)" : "(hidden)"}</span></span><span className="flex gap-1"><Button size="sm" variant="secondary" onClick={() => edit(t)}>Edit<span className="sr-only"> {t.name}</span></Button><Button size="sm" variant="ghost" onClick={() => run(() => deleteTestimonial(t.id), "Deleted")}>Delete<span className="sr-only"> {t.name}</span></Button></span></li>)}<li><Button size="sm" variant="secondary" onClick={() => edit(null)}>New testimonial</Button></li></ul>
      <form noValidate className="grid gap-3" onSubmit={async (e) => { e.preventDefault(); if (await run(() => saveTestimonial({ id: id || undefined, ...v }), "Testimonial saved", setError)) edit(null); }}>
        <h3 className="font-semibold">{id ? "Edit testimonial" : "New testimonial"}</h3><Err m={error} />
        <Input label="Name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /><Input label="Role line" value={v.roleLine} onChange={(e) => setV({ ...v, roleLine: e.target.value })} /><Textarea label="Quote" rows={4} value={v.quote} onChange={(e) => setV({ ...v, quote: e.target.value })} />
        <Checkbox label="The person gave consent to be quoted" checked={v.consent} onChange={(e) => setV({ ...v, consent: e.target.checked })} /><Checkbox label="Show on the home page" checked={v.featured} onChange={(e) => setV({ ...v, featured: e.target.checked })} />
        <Button type="submit" className="self-start">Save testimonial</Button></form>
    </div>
  );
}

export default function AdminContentPage() {
  const c = useAppState((s) => s.siteContent);
  return (
    <AdminPage title="Site content" description="Home page, banner, menu, pages, FAQs, help articles and testimonials." permission={["content.manage"]}>
      <Tabs label="Site content" tabs={[
        { id: "home", label: "Home and SEO", content: <Home c={c} /> }, { id: "menu", label: "Menu", content: <Menu c={c} /> }, { id: "pages", label: "Pages", content: <Pages c={c} /> },
        { id: "faq", label: "FAQs", content: <Faqs c={c} /> }, { id: "help", label: "Help articles", content: <Help /> }, { id: "tm", label: "Testimonials", content: <Testimonials /> },
      ]} />
    </AdminPage>
  );
}

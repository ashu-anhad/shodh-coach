"use client";

import { useState } from "react";

import { CoverArt } from "~/components/catalogue/Cards";
import { Button } from "~/components/ui/Button";
import { Checkbox, Input, Select, Textarea } from "~/components/ui/fields";
import { TOOLS } from "~/data/taxonomy";
import { formatPaise } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { can } from "~/lib/permissions";
import { LEVEL_LABEL, TYPE_LABEL } from "~/lib/selectors";
import { errorMessage } from "~/lib/services/base";
import { type CourseDetailsPatch, updateCourse } from "~/lib/services/studio";
import { toast } from "~/lib/toast";
import type { Course } from "~/lib/types";

const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);

/** Runs a save and shows the service's message when it is refused. */
function useSave(courseId: string) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (patch: CourseDetailsPatch) => {
    setBusy(true);
    setError("");
    try { await updateCourse(courseId, patch); toast.success("Saved"); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  return { error, busy, save };
}

export function DetailsForm({ course }: { course: Course }) {
  const app = useAppState((s) => s);
  const { user } = useCurrentUser();
  const { error, busy, save } = useSave(course.id);
  const [v, setV] = useState({
    title: course.title, subtitle: course.subtitle, description: course.description, outcomes: course.outcomes.join("\n"), audience: course.audience.join("\n"),
    prerequisites: course.prerequisites.join("\n"), level: course.level, type: course.type, language: course.language, stageId: String(course.stageId), categoryId: course.categoryId,
    tools: course.tools, instructorIds: course.instructorIds, faqs: course.faqs,
  });
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((x) => ({ ...x, [k]: val }));
  const canPickInstructors = !!user && can(user, "course.manage");

  return (
    <form noValidate className="grid max-w-3xl gap-4" onSubmit={(e) => {
      e.preventDefault();
      void save({ title: v.title, subtitle: v.subtitle, description: v.description, outcomes: lines(v.outcomes), audience: lines(v.audience), prerequisites: lines(v.prerequisites), level: v.level, type: v.type, language: v.language, stageId: Number(v.stageId), categoryId: v.categoryId, tools: v.tools, instructorIds: v.instructorIds, faqs: v.faqs.filter((f) => f.q.trim() && f.a.trim()) });
    }}>
      {error && <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
      <Input label="Title" value={v.title} onChange={(e) => set("title", e.target.value)} />
      <Input label="Subtitle" value={v.subtitle} onChange={(e) => set("subtitle", e.target.value)} />
      <Textarea label="Description" rows={5} hint="At least 50 characters." value={v.description} onChange={(e) => set("description", e.target.value)} />
      <Textarea label="What learners will learn" rows={4} hint="One outcome per line." value={v.outcomes} onChange={(e) => set("outcomes", e.target.value)} />
      <Textarea label="Who it is for" rows={3} hint="One per line." value={v.audience} onChange={(e) => set("audience", e.target.value)} />
      <Textarea label="Before you start" rows={3} hint="One per line." value={v.prerequisites} onChange={(e) => set("prerequisites", e.target.value)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Level" value={v.level} onChange={(e) => set("level", e.target.value as Course["level"])} options={Object.entries(LEVEL_LABEL).map(([value, label]) => ({ value, label }))} />
        <Select label="Format" value={v.type} onChange={(e) => set("type", e.target.value as Course["type"])} options={Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label }))} />
        <Select label="PhD stage" value={v.stageId} onChange={(e) => set("stageId", e.target.value)} options={app.stages.map((s) => ({ value: String(s.id), label: s.title }))} />
        <Select label="Category" value={v.categoryId} onChange={(e) => set("categoryId", e.target.value)} options={app.categories.map((c) => ({ value: c.id, label: c.name }))} />
        <Input label="Language" value={v.language} onChange={(e) => set("language", e.target.value)} />
      </div>
      <fieldset><legend className="mb-1 font-medium">Tools covered</legend><div className="grid gap-1 sm:grid-cols-3">{TOOLS.map((t) => <Checkbox key={t} label={t} checked={v.tools.includes(t)} onChange={(e) => set("tools", e.target.checked ? [...v.tools, t] : v.tools.filter((x) => x !== t))} />)}</div></fieldset>
      <fieldset disabled={!canPickInstructors}><legend className="mb-1 font-medium">Instructors{!canPickInstructors && <span className="text-sm font-normal text-muted"> (a content manager changes these)</span>}</legend>
        <div className="grid gap-1 sm:grid-cols-2">{app.instructors.map((p) => { const name = app.users.find((u) => u.id === p.userId)?.fullName ?? p.userId; return <Checkbox key={p.userId} label={name} checked={v.instructorIds.includes(p.userId)} onChange={(e) => set("instructorIds", e.target.checked ? [...v.instructorIds, p.userId] : v.instructorIds.filter((x) => x !== p.userId))} />; })}</div></fieldset>
      <fieldset className="grid gap-2"><legend className="mb-1 font-medium">Questions and answers</legend>
        {v.faqs.map((f, i) => (
          <div key={i} className="grid gap-2 rounded-md border border-neutral-200 p-3">
            <Input label={`Question ${i + 1}`} value={f.q} onChange={(e) => set("faqs", v.faqs.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)))} />
            <Textarea label="Answer" rows={2} value={f.a} onChange={(e) => set("faqs", v.faqs.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)))} />
            <Button type="button" size="sm" variant="ghost" className="self-start" onClick={() => set("faqs", v.faqs.filter((_, j) => j !== i))}>Remove question {i + 1}</Button>
          </div>
        ))}
        <Button type="button" variant="secondary" size="sm" className="self-start" onClick={() => set("faqs", [...v.faqs, { q: "", a: "" }])}>Add a question</Button>
      </fieldset>
      <Button type="submit" loading={busy} className="self-start">Save details</Button>
    </form>
  );
}

const toLocal = (iso?: string) => (iso ? new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 16) : "");
const fromLocal = (s: string) => (s ? new Date(`${s}:00+05:30`).toISOString() : undefined);

export function PricingForm({ course }: { course: Course }) {
  const { error, busy, save } = useSave(course.id);
  const [price, setPrice] = useState(String(course.pricePaise / 100));
  const [compare, setCompare] = useState(course.compareAtPaise ? String(course.compareAtPaise / 100) : "");
  const [saleEnds, setSaleEnds] = useState(toLocal(course.saleEndsAt));
  const [lifetime, setLifetime] = useState(course.accessDays === null);
  const [days, setDays] = useState(String(course.accessDays ?? 365));
  const rupees = (s: string) => Math.round(Number(s) * 100);
  const valid = price !== "" && !Number.isNaN(Number(price));

  return (
    <form noValidate className="grid max-w-xl gap-4" onSubmit={(e) => {
      e.preventDefault();
      void save({ pricePaise: rupees(price), compareAtPaise: compare ? rupees(compare) : undefined, saleEndsAt: compare ? fromLocal(saleEnds) : undefined, accessDays: lifetime ? null : Number(days) });
    }}>
      {error && <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
      <Input label="Price (₹, including GST)" inputMode="decimal" hint="Enter 0 for a free course." value={price} onChange={(e) => setPrice(e.target.value)} />
      <Input label="Original price (₹), for a sale" inputMode="decimal" hint="Shown struck through. Leave empty for no sale." value={compare} onChange={(e) => setCompare(e.target.value)} />
      {compare && <Input label="Sale ends (IST)" type="datetime-local" hint="Leave empty to run the sale until you remove it." value={saleEnds} onChange={(e) => setSaleEnds(e.target.value)} />}
      <Checkbox label="Lifetime access" checked={lifetime} onChange={(e) => setLifetime(e.target.checked)} />
      {!lifetime && <Input label="Access (days after purchase)" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />}
      <p className="rounded-md bg-neutral-50 p-3 text-sm">GST of 18% is included in the price. Learners will see {valid ? (rupees(price) === 0 ? "Free" : formatPaise(rupees(price))) : "…"}{compare && Number(compare) > Number(price) ? ` instead of ${formatPaise(rupees(compare))}` : ""}.</p>
      <Button type="submit" loading={busy} className="self-start">Save pricing</Button>
    </form>
  );
}

export function SeoForm({ course }: { course: Course }) {
  const { error, busy, save } = useSave(course.id);
  const [slug, setSlug] = useState(course.slug);
  const [seoTitle, setSeoTitle] = useState(course.seoTitle ?? "");
  const [seoDescription, setSeoDescription] = useState(course.seoDescription ?? "");
  const [hue, setHue] = useState(course.hue);
  return (
    <form noValidate className="grid max-w-xl gap-4" onSubmit={(e) => { e.preventDefault(); void save({ slug, seoTitle: seoTitle || undefined, seoDescription: seoDescription || undefined, hue }); }}>
      {error && <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
      <div>
        <p className="font-medium">Cover</p>
        <CoverArt hue={hue} label={course.title} className="mt-1 max-w-sm" />
        <label htmlFor="hue" className="mt-2 block text-sm">Cover colour</label>
        <input id="hue" type="range" min={0} max={360} value={hue} onChange={(e) => setHue(Number(e.target.value))} className="w-full max-w-sm" />
        <p className="text-xs text-muted">The prototype generates covers. Image upload arrives with the backend.</p>
      </div>
      <Input label="Web address" hint={`/courses/${slug}`} value={slug} onChange={(e) => setSlug(e.target.value)} />
      <Input label="SEO title" hint={`${seoTitle.length} of 70 characters`} value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} />
      <Textarea label="SEO description" rows={3} hint={`${seoDescription.length} of 160 characters`} value={seoDescription} onChange={(e) => setSeoDescription(e.target.value)} />
      <div role="note" className="rounded-md border border-neutral-200 bg-white p-3 text-sm"><p className="text-xs text-muted">How it may look in search results</p><p className="mt-1 font-medium text-accent-800">{seoTitle || course.title}</p><p className="text-success">shodhcoach.com/courses/{slug}</p><p>{seoDescription || course.subtitle || "Add a description."}</p></div>
      <Button type="submit" loading={busy} className="self-start">Save media and SEO</Button>
    </form>
  );
}

export const CourseForms = { Details: DetailsForm, Pricing: PricingForm, Seo: SeoForm };

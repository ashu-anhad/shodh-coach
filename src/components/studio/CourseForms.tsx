"use client";

import { type ReactNode, useState } from "react";

import { CourseCover } from "~/components/catalogue/Cards";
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
import { SaveBar, useReportDirty } from "./EditorParts";

const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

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

/** A titled group of fields inside a step. */
export function Group({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <fieldset className="grid gap-4 rounded-lg border border-neutral-200 bg-white p-4">
      <legend className="sr-only">{title}</legend>
      <div aria-hidden="true"><p className="text-lg font-semibold">{title}</p>{description && <p className="text-sm text-muted">{description}</p>}</div>
      {children}
    </fieldset>
  );
}

const ErrorBox = ({ error }: { error: string }) => (error ? <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p> : null);

const detailsOf = (c: Course) => ({
  title: c.title, subtitle: c.subtitle, description: c.description, outcomes: c.outcomes.join("\n"), audience: c.audience.join("\n"),
  prerequisites: c.prerequisites.join("\n"), level: c.level, type: c.type, language: c.language, stageId: String(c.stageId), categoryId: c.categoryId,
  tools: c.tools, instructorIds: c.instructorIds, faqs: c.faqs,
});

export function DetailsForm({ course }: { course: Course }) {
  const app = useAppState((s) => s);
  const { user } = useCurrentUser();
  const { error, busy, save } = useSave(course.id);
  const [v, setV] = useState(() => detailsOf(course));
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((x) => ({ ...x, [k]: val }));
  const canPickInstructors = !!user && can(user, "course.manage");
  const dirty = !same(v, detailsOf(course));
  useReportDirty("basics", dirty);

  return (
    <form noValidate className="grid gap-5" onSubmit={(e) => {
      e.preventDefault();
      void save({ title: v.title, subtitle: v.subtitle, description: v.description, outcomes: lines(v.outcomes), audience: lines(v.audience), prerequisites: lines(v.prerequisites), level: v.level, type: v.type, language: v.language, stageId: Number(v.stageId), categoryId: v.categoryId, tools: v.tools, faqs: v.faqs.filter((f) => f.q.trim() && f.a.trim()),
        // Only a content manager may change the instructors; sending them unchanged would be refused for an instructor.
        ...(canPickInstructors && !same(v.instructorIds, course.instructorIds) && { instructorIds: v.instructorIds }) });
    }}>
      <ErrorBox error={error} />
      <Group title="About the course" description="What people see first on the course page.">
        <Input label="Title" value={v.title} onChange={(e) => set("title", e.target.value)} />
        <Input label="Subtitle" hint="One line under the title." value={v.subtitle} onChange={(e) => set("subtitle", e.target.value)} />
        <Textarea label="Description" rows={5} hint={`At least 50 characters (${v.description.trim().length} so far).`} value={v.description} onChange={(e) => set("description", e.target.value)} />
      </Group>
      <Group title="What learners get" description="Write one item per line.">
        <Textarea label="What learners will learn" rows={4} hint="At least one outcome." value={v.outcomes} onChange={(e) => set("outcomes", e.target.value)} />
        <Textarea label="Who it is for" rows={3} value={v.audience} onChange={(e) => set("audience", e.target.value)} />
        <Textarea label="Before you start" rows={3} hint="Anything learners should know or have first." value={v.prerequisites} onChange={(e) => set("prerequisites", e.target.value)} />
      </Group>
      <Group title="Where it fits" description="Used for the roadmap, catalogue filters and search.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="PhD stage" value={v.stageId} onChange={(e) => set("stageId", e.target.value)} options={app.stages.map((s) => ({ value: String(s.id), label: `${s.id}. ${s.title}` }))} />
          <Select label="Category" value={v.categoryId} onChange={(e) => set("categoryId", e.target.value)} placeholder="No category" options={app.categories.map((c) => ({ value: c.id, label: c.name }))} />
          <Select label="Level" value={v.level} onChange={(e) => set("level", e.target.value as Course["level"])} options={Object.entries(LEVEL_LABEL).map(([value, label]) => ({ value, label }))} />
          <Select label="Format" value={v.type} onChange={(e) => set("type", e.target.value as Course["type"])} options={Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label }))} />
          <Input label="Language" value={v.language} onChange={(e) => set("language", e.target.value)} />
        </div>
        <fieldset><legend className="mb-1 font-medium">Tools covered <span className="text-sm font-normal text-muted">(optional)</span></legend><div className="grid gap-1 sm:grid-cols-3">{TOOLS.map((t) => <Checkbox key={t} label={t} checked={v.tools.includes(t)} onChange={(e) => set("tools", e.target.checked ? [...v.tools, t] : v.tools.filter((x) => x !== t))} />)}</div></fieldset>
      </Group>
      <Group title="Instructors" description={canPickInstructors ? "Who teaches the course. They can edit it and are shown on the course page." : "A content manager changes these."}>
        <fieldset disabled={!canPickInstructors}><legend className="sr-only">Instructors</legend>
          <div className="grid gap-1 sm:grid-cols-2">{app.instructors.map((p) => { const name = app.users.find((u) => u.id === p.userId)?.fullName ?? p.userId; return <Checkbox key={p.userId} label={name} checked={v.instructorIds.includes(p.userId)} onChange={(e) => set("instructorIds", e.target.checked ? [...v.instructorIds, p.userId] : v.instructorIds.filter((x) => x !== p.userId))} />; })}</div></fieldset>
      </Group>
      <Group title="Questions and answers" description="Optional. Shown at the bottom of the course page.">
        {v.faqs.map((f, i) => (
          <div key={i} className="grid gap-2 rounded-md border border-neutral-200 p-3">
            <Input label={`Question ${i + 1}`} value={f.q} onChange={(e) => set("faqs", v.faqs.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)))} />
            <Textarea label="Answer" rows={2} value={f.a} onChange={(e) => set("faqs", v.faqs.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)))} />
            <Button type="button" size="sm" variant="ghost" className="self-start" onClick={() => set("faqs", v.faqs.filter((_, j) => j !== i))}>Remove question {i + 1}</Button>
          </div>
        ))}
        <Button type="button" variant="secondary" size="sm" className="self-start" onClick={() => set("faqs", [...v.faqs, { q: "", a: "" }])}>+ Add a question</Button>
      </Group>
      <SaveBar dirty={dirty} busy={busy} label="Save basics" onDiscard={() => setV(detailsOf(course))} />
    </form>
  );
}

const toLocal = (iso?: string) => (iso ? new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 16) : "");
const fromLocal = (s: string) => (s ? new Date(`${s}:00+05:30`).toISOString() : undefined);
const pricingOf = (c: Course) => ({
  paid: c.pricePaise > 0, price: c.pricePaise ? String(c.pricePaise / 100) : "", sale: c.compareAtPaise !== undefined,
  compare: c.compareAtPaise ? String(c.compareAtPaise / 100) : "", saleEnds: toLocal(c.saleEndsAt), lifetime: c.accessDays === null, days: String(c.accessDays ?? 365),
});

export function PricingForm({ course }: { course: Course }) {
  const { error, busy, save } = useSave(course.id);
  const [v, setV] = useState(() => pricingOf(course));
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((x) => ({ ...x, [k]: val }));
  const rupees = (s: string) => Math.round(Number(s) * 100);
  const pricePaise = v.paid ? rupees(v.price) : 0;
  const valid = !v.paid || (v.price !== "" && !Number.isNaN(Number(v.price)) && Number(v.price) > 0);
  const onSale = v.paid && v.sale && v.compare !== "";
  const dirty = !same(v, pricingOf(course));
  useReportDirty("pricing", dirty);

  return (
    <form noValidate className="grid gap-5" onSubmit={(e) => {
      e.preventDefault();
      void save({ pricePaise, compareAtPaise: onSale ? rupees(v.compare) : undefined, saleEndsAt: onSale ? fromLocal(v.saleEnds) : undefined, accessDays: v.lifetime ? null : Number(v.days) });
    }}>
      <ErrorBox error={error} />
      <Group title="Price">
        <fieldset><legend className="sr-only">Free or paid</legend>
          <div className="flex flex-wrap gap-2">
            {[{ val: false, l: "Free", h: "Anyone can enrol" }, { val: true, l: "Paid", h: "Learners buy it" }].map((o) => (
              <label key={o.l} className={`flex min-h-tap cursor-pointer items-center gap-3 rounded-md border px-4 py-2 ${v.paid === o.val ? "border-accent bg-accent-50" : "border-neutral-300"}`}>
                <input type="radio" name="course-price" checked={v.paid === o.val} onChange={() => set("paid", o.val)} />
                <span><span className="block font-medium">{o.l}</span><span className="block text-xs text-muted">{o.h}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        {v.paid && <Input label="Price (₹, including GST)" inputMode="decimal" value={v.price} error={v.price && !valid ? "Enter a price above 0." : undefined} onChange={(e) => set("price", e.target.value)} />}
        {v.paid && <Checkbox label="Run a sale (show an original price struck through)" checked={v.sale} onChange={(e) => set("sale", e.target.checked)} />}
        {v.paid && v.sale && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Original price (₹)" inputMode="decimal" hint="Must be higher than the price." value={v.compare} onChange={(e) => set("compare", e.target.value)} />
            <Input label="Sale ends (IST)" type="datetime-local" hint="Optional. Empty runs it until you stop it." value={v.saleEnds} onChange={(e) => set("saleEnds", e.target.value)} />
          </div>
        )}
      </Group>
      <Group title="Access" description="How long learners can open the course after they join.">
        <Checkbox label="Lifetime access" checked={v.lifetime} onChange={(e) => set("lifetime", e.target.checked)} />
        {!v.lifetime && <Input label="Access (days after joining)" inputMode="numeric" value={v.days} onChange={(e) => set("days", e.target.value)} />}
      </Group>
      <p role="note" className="rounded-md bg-neutral-50 p-3 text-sm">
        Learners will see <strong>{!valid ? "…" : pricePaise === 0 ? "Free" : formatPaise(pricePaise)}</strong>
        {onSale && Number(v.compare) > Number(v.price) ? <> instead of <s>{formatPaise(rupees(v.compare))}</s></> : null}
        {pricePaise > 0 && " (GST of 18% included)"}, with {v.lifetime ? "lifetime access" : `${v.days || "…"} days of access`}.
      </p>
      <SaveBar dirty={dirty} busy={busy} label="Save pricing" onDiscard={() => setV(pricingOf(course))} />
    </form>
  );
}

const pageOf = (c: Course) => ({ slug: c.slug, seoTitle: c.seoTitle ?? "", seoDescription: c.seoDescription ?? "", hue: c.hue });

export function SeoForm({ course }: { course: Course }) {
  const { error, busy, save } = useSave(course.id);
  const [v, setV] = useState(() => pageOf(course));
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((x) => ({ ...x, [k]: val }));
  const dirty = !same(v, pageOf(course));
  useReportDirty("page", dirty);
  return (
    <form noValidate className="grid gap-5" onSubmit={(e) => { e.preventDefault(); void save({ slug: v.slug, seoTitle: v.seoTitle || undefined, seoDescription: v.seoDescription || undefined, hue: v.hue }); }}>
      <ErrorBox error={error} />
      <Group title="Cover" description="Covers are made from the title, category and this colour.">
        <CourseCover course={{ ...course, hue: v.hue }} className="max-w-sm" />
        <div><label htmlFor="hue" className="block text-sm font-medium">Cover colour</label>
          <input id="hue" type="range" min={0} max={360} value={v.hue} onChange={(e) => set("hue", Number(e.target.value))} className="min-h-tap w-full max-w-sm" /></div>
      </Group>
      <Group title="Web address and search" description="Optional. Search engines use the course title and subtitle when these are empty.">
        <Input label="Web address" hint={`shodhcoach.com/courses/${v.slug}${course.status === "published" ? " — changing it breaks links people have shared" : ""}`} value={v.slug} onChange={(e) => set("slug", e.target.value)} />
        <Input label="Search title" hint={`${v.seoTitle.length} of 70 characters`} value={v.seoTitle} onChange={(e) => set("seoTitle", e.target.value)} />
        <Textarea label="Search description" rows={3} hint={`${v.seoDescription.length} of 160 characters`} value={v.seoDescription} onChange={(e) => set("seoDescription", e.target.value)} />
        <div role="note" className="rounded-md border border-neutral-200 bg-white p-3 text-sm"><p className="text-xs text-muted">How it may look in search results</p><p className="mt-1 font-medium text-accent-800">{v.seoTitle || course.title}</p><p className="text-success-800">shodhcoach.com/courses/{v.slug}</p><p>{v.seoDescription || course.subtitle || "Add a description."}</p></div>
      </Group>
      <SaveBar dirty={dirty} busy={busy} label="Save course page" onDiscard={() => setV(pageOf(course))} />
    </form>
  );
}

export const CourseForms = { Details: DetailsForm, Pricing: PricingForm, Seo: SeoForm };

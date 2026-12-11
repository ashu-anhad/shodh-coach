"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";

import { BundleCard, CourseCard, SessionCard } from "~/components/catalogue/Cards";
import { Icon } from "~/components/layout/Icon";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { Drawer } from "~/components/ui/Modal";
import { EmptyState } from "~/components/ui/EmptyState";
import { Pagination } from "~/components/ui/Pagination";
import { Select } from "~/components/ui/fields";
import { TOOLS } from "~/data/taxonomy";
import { useAppState } from "~/lib/hooks";
import { bundleValue, instructorsOf, LEVEL_LABEL, publishedCourses, TYPE_LABEL } from "~/lib/selectors";
import { rank, courseFields, searchAll } from "~/lib/search";
import type { Course } from "~/lib/types";
import { SectionHeading } from "~/components/ui/Section";

const PAGE_SIZE = 12;
const SORTS = [
  { value: "popular", label: "Most popular" },
  { value: "rating", label: "Highest rated" },
  { value: "newest", label: "Newest" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
];
const PRICES = [
  { value: "free", label: "Free" },
  { value: "u1000", label: "Under ₹1,000" },
  { value: "u3000", label: "Under ₹3,000" },
  { value: "paid", label: "Paid" },
];
const FILTER_KEYS = ["stage", "cat", "tool", "level", "type", "price", "rating"] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

function matchesPrice(c: Course, price: string) {
  if (price === "free") return c.pricePaise === 0;
  if (price === "paid") return c.pricePaise > 0;
  if (price === "u1000") return c.pricePaise < 100000;
  if (price === "u3000") return c.pricePaise < 300000;
  return true;
}

function Catalogue() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [drawer, setDrawer] = useState(false);
  const app = useAppState((s) => s);
  const state = app;

  const q = params.get("q") ?? "";
  const sort = params.get("sort") ?? (q ? "relevance" : "popular");
  const page = Math.max(1, Number(params.get("page")) || 1);
  const get = (k: FilterKey) => params.get(k) ?? "";

  const setParams = (changes: Record<string, string | null>, keepPage = false) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!keepPage) next.delete("page");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const results = useMemo(() => {
    const live = publishedCourses(state.courses);
    let list = q ? rank(live, q, courseFields(state)) : live;
    list = list.filter(
      (c) =>
        (!get("stage") || c.stageId === Number(get("stage"))) &&
        (!get("cat") || c.categoryId === get("cat")) &&
        (!get("tool") || c.tools.includes(get("tool"))) &&
        (!get("level") || c.level === get("level")) &&
        (!get("type") || c.type === get("type")) &&
        (!get("price") || matchesPrice(c, get("price"))) &&
        (!get("rating") || c.rating >= Number(get("rating"))),
    );
    if (sort !== "relevance") {
      const by: Record<string, (a: Course, b: Course) => number> = {
        popular: (a, b) => b.enrolmentCount - a.enrolmentCount,
        rating: (a, b) => b.rating - a.rating || b.ratingCount - a.ratingCount,
        newest: (a, b) => b.publishedAt.localeCompare(a.publishedAt),
        price_asc: (a, b) => a.pricePaise - b.pricePaise,
        price_desc: (a, b) => b.pricePaise - a.pricePaise,
      };
      list = [...list].sort(by[sort] ?? by.popular);
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.courses, state.users, state.categories, params, q, sort]);

  const others = useMemo(() => (q ? searchAll(app, q) : null), [q, app]);

  const active = FILTER_KEYS.filter((k) => get(k));
  const shown = results.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const nameOf = (c: Course) => instructorsOf(c, state.users).map((u) => u.fullName).join(", ");
  const stageTitle = (id: number) => state.stages.find((s) => s.id === id)?.title;
  const levelOptions = Object.entries(LEVEL_LABEL).map(([value, label]) => ({ value, label }));
  const typeOptions = Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label }));

  const filters = (
    <div className="grid gap-4">
      <Select label="PhD stage" value={get("stage")} onChange={(e) => setParams({ stage: e.target.value })} placeholder="All stages" options={state.stages.map((s) => ({ value: String(s.id), label: s.title }))} />
      <Select label="Category" value={get("cat")} onChange={(e) => setParams({ cat: e.target.value })} placeholder="All categories" options={state.categories.map((c) => ({ value: c.id, label: c.name }))} />
      <Select label="Tool" value={get("tool")} onChange={(e) => setParams({ tool: e.target.value })} placeholder="Any tool" options={TOOLS.map((t) => ({ value: t, label: t }))} />
      <Select label="Level" value={get("level")} onChange={(e) => setParams({ level: e.target.value })} placeholder="Any level" options={levelOptions} />
      <Select label="Format" value={get("type")} onChange={(e) => setParams({ type: e.target.value })} placeholder="Any format" options={typeOptions} />
      <Select label="Price" value={get("price")} onChange={(e) => setParams({ price: e.target.value })} placeholder="Any price" options={PRICES} />
      <Select label="Rating" value={get("rating")} onChange={(e) => setParams({ rating: e.target.value })} placeholder="Any rating" options={[{ value: "4", label: "4.0 and up" }, { value: "4.5", label: "4.5 and up" }]} />
      {active.length > 0 && (
        <Button variant="ghost" onClick={() => setParams(Object.fromEntries(FILTER_KEYS.map((k) => [k, null])))}>Clear all filters</Button>
      )}
    </div>
  );

  return (
    <>
      <PageTitle>Courses</PageTitle>
      <PageHeader title="Courses" description="Recorded and cohort courses for every stage of your PhD." />

      <form role="search" className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); setParams({ q: String(new FormData(e.currentTarget).get("q") ?? "").trim() || null, sort: null }); }}>
        <label htmlFor="catalogue-search" className="sr-only">Search courses, bundles, sessions and instructors</label>
        <input id="catalogue-search" name="q" type="search" defaultValue={q} key={q} placeholder="Search courses, tools, instructors" className="min-h-tap flex-1 rounded-md border border-neutral-500 bg-white px-3" />
        <Button type="submit">Search</Button>
      </form>

      <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
        <aside className="hidden lg:block" aria-label="Filters">{filters}</aside>
        <div>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <p role="status" className="text-sm text-muted">{results.length} {results.length === 1 ? "course" : "courses"}{q && <> for “{q}”</>}</p>
            <div className="flex items-end gap-2">
              <Button variant="secondary" className="lg:hidden" onClick={() => setDrawer(true)}>
                <Icon name="filter" className="size-4" /> Filters{active.length ? ` (${active.length})` : ""}
              </Button>
              <Select label="Sort by" value={sort} onChange={(e) => setParams({ sort: e.target.value })} options={q ? [{ value: "relevance", label: "Best match" }, ...SORTS] : SORTS} />
            </div>
          </div>

          {active.length > 0 && (
            <ul className="mb-4 flex flex-wrap gap-2" aria-label="Active filters">
              {active.map((k) => (
                <li key={k}>
                  <button type="button" onClick={() => setParams({ [k]: null })} className="inline-flex min-h-tap items-center gap-1 rounded-full border border-neutral-300 bg-white px-3 text-sm">
                    {k === "stage" ? stageTitle(Number(get(k))) : k === "cat" ? state.categories.find((c) => c.id === get(k))?.name : k === "rating" ? `${get(k)}+ stars` : get(k)}
                    <span className="sr-only">Remove filter</span><span aria-hidden="true">×</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {shown.length === 0 ? (
            <EmptyState title="No courses match" description="Try fewer filters or a different search term." action={<Button variant="secondary" href="/courses">Clear search and filters</Button>} />
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {shown.map((c) => (
                <li key={c.id} className="flex"><div className="flex w-full"><CourseCard course={c} instructors={nameOf(c)} stageLabel={stageTitle(c.stageId)} /></div></li>
              ))}
            </ul>
          )}
          <Pagination className="mt-6" page={page} pageSize={PAGE_SIZE} total={results.length} onPageChange={(p) => setParams({ page: String(p) }, true)} label="Course pages" />

          {others && (others.bundles.length > 0 || others.sessions.length > 0 || others.instructors.length > 0) && (
            <div className="mt-10 grid gap-8 border-t border-neutral-200 pt-6">
              {others.bundles.length > 0 && (
                <section aria-labelledby="r-bundles"><SectionHeading id="r-bundles" icon="tag" tone="teal" title="Bundles" className="mb-4" />
                  <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{others.bundles.map((b) => <li key={b.id}><BundleCard bundle={b} courseCount={b.courseIds.length} valuePaise={bundleValue(state.courses, b.courseIds)} /></li>)}</ul></section>
              )}
              {others.sessions.length > 0 && (
                <section aria-labelledby="r-sessions"><SectionHeading id="r-sessions" icon="video" tone="marigold" title="Live sessions" className="mb-4" />
                  <ul className="grid gap-4 sm:grid-cols-2">{others.sessions.map((s) => <li key={s.id}><SessionCard session={s} hosts={s.hostIds.map((id) => state.users.find((u) => u.id === id)?.fullName).filter(Boolean).join(", ")} /></li>)}</ul></section>
              )}
              {others.instructors.length > 0 && (
                <section aria-labelledby="r-people"><SectionHeading id="r-people" icon="users" tone="rose" title="Instructors" className="mb-4" />
                  <ul className="flex flex-wrap gap-2">{others.instructors.map((u) => <li key={u.id}><Button variant="secondary" href={`/instructors/${u.id}`}>{u.fullName}</Button></li>)}</ul></section>
              )}
            </div>
          )}
        </div>
      </div>

      <Drawer open={drawer} onClose={() => setDrawer(false)} title="Filters" footer={<Button fullWidth onClick={() => setDrawer(false)}>Show {results.length} courses</Button>}>
        {filters}
      </Drawer>
    </>
  );
}

export default function CoursesPage() {
  return (
    <Suspense fallback={null}>
      <Catalogue />
    </Suspense>
  );
}

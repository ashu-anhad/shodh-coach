"use client";

import { useMemo } from "react";

import { BundleCard } from "~/components/catalogue/Cards";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { useAppState } from "~/lib/hooks";
import { bundleValue } from "~/lib/selectors";

export default function BundlesPage() {
  const bundles = useAppState((s) => s.bundles);
  const courses = useAppState((s) => s.courses);
  const live = useMemo(() => bundles.filter((b) => b.status === "published"), [bundles]);
  const paths = live.filter((b) => b.isLearningPath);
  const rest = live.filter((b) => !b.isLearningPath);
  const grid = (list: typeof live) => (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {list.map((b) => <li key={b.id} className="flex"><div className="flex w-full"><BundleCard bundle={b} courseCount={b.courseIds.length} valuePaise={bundleValue(courses, b.courseIds)} /></div></li>)}
    </ul>
  );
  return (
    <>
      <PageTitle>Bundles and learning paths</PageTitle>
      <PageHeader title="Bundles and learning paths" description="Several courses at a lower price than buying them one by one." />
      {paths.length > 0 && <section aria-labelledby="paths" className="mb-10"><h2 id="paths" className="mb-3 text-xl font-semibold">Learning paths</h2>{grid(paths)}</section>}
      {rest.length > 0 && <section aria-labelledby="bundles"><h2 id="bundles" className="mb-3 text-xl font-semibold">Bundles</h2>{grid(rest)}</section>}
    </>
  );
}

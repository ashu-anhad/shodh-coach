"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMemo } from "react";

import { CourseCard, CoverArt } from "~/components/catalogue/Cards";
import { NotFoundPage } from "~/components/layout/ErrorPages";
import { PageTitle } from "~/components/layout/PageTitle";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Price } from "~/components/ui/Price";
import { addToCart } from "~/lib/cart";
import { formatPaise } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { activeEnrolment, bundleBySlug, bundleValue, instructorsOf } from "~/lib/selectors";
import { SectionHeading } from "~/components/ui/Section";

export default function BundleDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { user } = useCurrentUser();
  const bundle = useAppState((s) => bundleBySlug(s, slug));
  const courses = useAppState((s) => s.courses);
  const users = useAppState((s) => s.users);
  const enrolments = useAppState((s) => s.enrolments);

  const included = useMemo(() => (bundle ? courses.filter((c) => bundle.courseIds.includes(c.id)) : []), [bundle, courses]);
  if (!bundle || bundle.status !== "published") return <NotFoundPage />;

  const value = bundleValue(courses, bundle.courseIds);
  const savings = Math.max(0, value - bundle.pricePaise);
  const ownedCount = included.filter((c) => activeEnrolment(enrolments, user?.id, c.id)).length;

  return (
    <>
      <PageTitle>{bundle.title}</PageTitle>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted"><Link href="/bundles" className="underline">Bundles</Link></nav>
      <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
        <div className="min-w-0">
          <div className="flex flex-wrap gap-2"><Badge tone="accent">{bundle.isLearningPath ? "Learning path" : "Bundle"}</Badge></div>
          <h1 className="mt-2 text-3xl font-semibold sm:text-4xl">{bundle.title}</h1>
          <p className="mt-2 text-lg text-muted">{bundle.subtitle}</p>
          <p className="mt-4 whitespace-pre-line">{bundle.description}</p>
          {bundle.extras.length > 0 && (
            <section aria-labelledby="extras" className="mt-6"><SectionHeading id="extras" icon="info" tone="teal" title="Also included" />
              <ul className="mt-2 list-disc pl-5">{bundle.extras.map((e) => <li key={e}>{e}</li>)}</ul></section>
          )}
          <section aria-labelledby="courses" className="mt-8">
            <SectionHeading id="courses" icon="tag" tone="marigold" title={<>{included.length} courses{bundle.isLearningPath ? ", in this order" : ""}</>} className="mb-4" />
            <ol className="grid gap-4 sm:grid-cols-2">
              {included.map((c) => <li key={c.id} className="flex"><div className="flex w-full"><CourseCard course={c} instructors={instructorsOf(c, users).map((u) => u.fullName).join(", ")} /></div></li>)}
            </ol>
          </section>
        </div>
        <aside className="lg:sticky lg:top-20 lg:self-start" aria-label="Buy this bundle">
          <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
            <CoverArt hue={bundle.hue} label={bundle.isLearningPath ? "Learning path" : "Bundle"} title={bundle.title} icon={bundle.isLearningPath ? "map" : "book"} />
            <div className="mt-4 text-2xl"><Price paise={bundle.pricePaise} originalPaise={value} /></div>
            <p className="text-xs text-muted">Includes GST</p>
            {savings > 0 && <p className="mt-2 font-medium text-success">You save {formatPaise(savings)} ({Math.round((savings / value) * 100)}%)</p>}
            {ownedCount > 0 && <p className="mt-2 text-sm text-muted">You already own {ownedCount} of these courses. The bundle price is not reduced, but you will not lose access to anything.</p>}
            <div className="mt-4 grid gap-2">
              <Button fullWidth onClick={() => router.push(`/checkout?buy=bundle:${bundle.id}`)}>Buy now</Button>
              <Button fullWidth variant="secondary" onClick={() => addToCart({ type: "bundle", id: bundle.id })}>Add to cart</Button>
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}

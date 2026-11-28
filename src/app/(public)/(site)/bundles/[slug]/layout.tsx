import type { Metadata } from "next";

import { bundleJsonLd, bundleMetadata, jsonLd, seoCatalogue, siteUrl } from "~/server/seo";

type Props = { params: Promise<{ slug: string }>; children: React.ReactNode };

export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  const { slug } = await params;
  const bundle = (await seoCatalogue()).bundles.find((b) => b.slug === slug && b.status === "published");
  return bundle ? bundleMetadata(bundle, `${siteUrl()}/bundles/${slug}`) : { title: "Bundle not found", robots: { index: false } };
}

export default async function BundleLayout({ params, children }: Props) {
  const { slug } = await params;
  const bundle = (await seoCatalogue()).bundles.find((b) => b.slug === slug && b.status === "published");
  return (
    <>
      {bundle && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(bundleJsonLd(bundle, `${siteUrl()}/bundles/${slug}`)) }} />}
      {children}
    </>
  );
}

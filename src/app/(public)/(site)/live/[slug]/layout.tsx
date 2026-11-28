import type { Metadata } from "next";

import { jsonLd, seoCatalogue, sessionJsonLd, sessionMetadata, siteUrl } from "~/server/seo";

type Props = { params: Promise<{ slug: string }>; children: React.ReactNode };

export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  const { slug } = await params;
  const session = (await seoCatalogue()).sessions.find((s) => s.slug === slug);
  return session ? sessionMetadata(session, `${siteUrl()}/live/${slug}`) : { title: "Session not found", robots: { index: false } };
}

export default async function LiveLayout({ params, children }: Props) {
  const { slug } = await params;
  const session = (await seoCatalogue()).sessions.find((s) => s.slug === slug && s.status !== "cancelled");
  return (
    <>
      {session && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(sessionJsonLd(session, `${siteUrl()}/live/${slug}`)) }} />}
      {children}
    </>
  );
}

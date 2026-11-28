import type { Metadata } from "next";

import { courseJsonLd, courseMetadata, jsonLd, seoCatalogue, siteUrl } from "~/server/seo";

type Props = { params: Promise<{ slug: string }>; children: React.ReactNode };

export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  const { slug } = await params;
  const course = (await seoCatalogue()).courses.find((c) => c.slug === slug && c.status === "published");
  return course ? courseMetadata(course, `${siteUrl()}/courses/${slug}`) : { title: "Course not found", robots: { index: false } };
}

export default async function CourseLayout({ params, children }: Props) {
  const { slug } = await params;
  const course = (await seoCatalogue()).courses.find((c) => c.slug === slug && c.status === "published");
  return (
    <>
      {course && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(courseJsonLd(course, `${siteUrl()}/courses/${slug}`)) }} />}
      {children}
    </>
  );
}

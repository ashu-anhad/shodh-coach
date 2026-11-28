import type { MetadataRoute } from "next";

import { seoCatalogue, siteUrl } from "~/server/seo";

export const dynamic = "force-dynamic";

const STATIC = ["", "/roadmap", "/courses", "/bundles", "/live", "/mentors", "/pricing", "/resources", "/instructors", "/help", "/faq", "/about", "/contact", "/verify"];

/** Every public page a search engine should know about. Drafts, private areas and API routes are left out. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const c = await seoCatalogue();
  const entry = (path: string, lastModified?: string): MetadataRoute.Sitemap[number] => ({ url: `${base}${path}`, ...(lastModified ? { lastModified: new Date(lastModified) } : {}) });
  return [
    ...STATIC.map((p) => entry(p)),
    ...c.courses.filter((x) => x.status === "published").map((x) => entry(`/courses/${x.slug}`, x.publishedAt)),
    ...c.bundles.filter((x) => x.status === "published").map((x) => entry(`/bundles/${x.slug}`)),
    ...c.sessions.filter((x) => x.status !== "cancelled").map((x) => entry(`/live/${x.slug}`, x.startsAt)),
    ...c.instructors.map((x) => entry(`/instructors/${x.userId}`)),
    ...c.helpArticles.map((x) => entry(`/help/${x.slug}`)),
    ...c.siteContent.pages.filter((x) => x.published).map((x) => entry(`/legal/${x.slug}`, x.updated)),
  ];
}

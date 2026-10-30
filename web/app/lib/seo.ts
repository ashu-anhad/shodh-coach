import type { MetaDescriptor } from "react-router";

import { site } from "~/config/site";

export interface MetaInput {
  title: string;
  description?: string;
  /** Path of the page, e.g. `/courses/research-methods`; becomes the canonical URL. */
  path: string;
  /** Absolute URL or site-relative path of the share image. */
  image?: string;
  /** JSON-LD object(s) (module 04 adds Course, Organization and FAQ). */
  jsonLd?: Record<string, unknown> | Record<string, unknown>[];
  /** Keep the page out of search results (e.g. cart, verify pages). */
  noIndex?: boolean;
}

function absolute(pathOrUrl: string): string {
  return /^https?:\/\//.test(pathOrUrl) ? pathOrUrl : new URL(pathOrUrl, site.url).toString();
}

/** React Router `meta` entries: title, description, canonical, Open Graph and Twitter tags. */
export function buildMeta({
  title,
  description = site.description,
  path,
  image = site.defaultImage,
  jsonLd,
  noIndex,
}: MetaInput): MetaDescriptor[] {
  const fullTitle = title === site.name ? title : `${title} | ${site.name}`;
  const url = absolute(path);
  const imageUrl = absolute(image);
  const meta: MetaDescriptor[] = [
    { title: fullTitle },
    { name: "description", content: description },
    { tagName: "link", rel: "canonical", href: url },
    { property: "og:type", content: "website" },
    { property: "og:site_name", content: site.name },
    { property: "og:title", content: fullTitle },
    { property: "og:description", content: description },
    { property: "og:url", content: url },
    { property: "og:image", content: imageUrl },
    { property: "og:locale", content: "en_IN" },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: fullTitle },
    { name: "twitter:description", content: description },
    { name: "twitter:image", content: imageUrl },
  ];
  if (noIndex) meta.push({ name: "robots", content: "noindex" });
  for (const ld of jsonLd === undefined ? [] : Array.isArray(jsonLd) ? jsonLd : [jsonLd]) {
    meta.push({ "script:ld+json": ld });
  }
  return meta;
}

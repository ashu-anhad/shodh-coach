import type { Metadata } from "next";

import { createSeedState } from "~/data/seed";
import type { Bundle, Course, LiveSession } from "~/lib/types";
import { getPublicSnapshot } from "./catalogue/cache";
import { getDb } from "./db/client";
import type { PublicSnapshot } from "./catalogue/snapshot";
import { loadEnv } from "./env";

const SITE = "ShodhCoach";

/** The catalogue for page metadata: the database in API mode, the sample data in demo mode. */
export async function seoCatalogue(): Promise<Pick<PublicSnapshot, "courses" | "bundles" | "sessions" | "helpArticles" | "siteContent" | "users" | "instructors">> {
  if (process.env.NEXT_PUBLIC_MODE === "api") {
    try { return JSON.parse((await getPublicSnapshot(getDb())).body) as PublicSnapshot; } catch { /* fall through to empty */ }
    return { courses: [], bundles: [], sessions: [], helpArticles: [], siteContent: createSeedState().siteContent, users: [], instructors: [] };
  }
  return createSeedState();
}

export const siteUrl = () => loadEnv().APP_URL.replace(/\/$/, "");

/** Safe to place inside a <script> tag: "<" is escaped so data can never close the tag. */
export const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c");

const clip = (s: string, n = 158) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export function courseMetadata(c: Course, url: string): Metadata {
  const title = c.seoTitle ?? c.title;
  const description = clip(c.seoDescription ?? (c.subtitle ? `${c.subtitle}. ${c.description}` : c.description));
  return { title, description, alternates: { canonical: url }, openGraph: { title, description, url, type: "website", siteName: SITE } };
}

export function courseJsonLd(c: Course, url: string) {
  return {
    "@context": "https://schema.org", "@type": "Course", name: c.title, description: c.description || c.subtitle, url, inLanguage: c.language,
    provider: { "@type": "Organization", name: SITE, sameAs: siteUrl() },
    ...(c.ratingCount > 0 ? { aggregateRating: { "@type": "AggregateRating", ratingValue: c.rating, ratingCount: c.ratingCount } } : {}),
    offers: { "@type": "Offer", price: (c.pricePaise / 100).toFixed(2), priceCurrency: "INR", availability: "https://schema.org/InStock", url },
  };
}

export function bundleMetadata(b: Bundle, url: string): Metadata {
  const description = clip(`${b.subtitle}. ${b.description}`);
  return { title: b.title, description, alternates: { canonical: url }, openGraph: { title: b.title, description, url, type: "website", siteName: SITE } };
}

export function bundleJsonLd(b: Bundle, url: string) {
  return { "@context": "https://schema.org", "@type": "Product", name: b.title, description: b.description, url, offers: { "@type": "Offer", price: (b.pricePaise / 100).toFixed(2), priceCurrency: "INR", availability: "https://schema.org/InStock", url } };
}

export function sessionMetadata(s: LiveSession, url: string): Metadata {
  const description = clip(s.description);
  return { title: s.title, description, alternates: { canonical: url }, openGraph: { title: s.title, description, url, type: "website", siteName: SITE } };
}

export function sessionJsonLd(s: LiveSession, url: string) {
  return {
    "@context": "https://schema.org", "@type": "Event", name: s.title, description: s.description, url, startDate: s.startsAt, endDate: new Date(new Date(s.startsAt).getTime() + s.durationMin * 60e3).toISOString(),
    eventAttendanceMode: "https://schema.org/OnlineEventAttendanceMode", eventStatus: s.status === "cancelled" ? "https://schema.org/EventCancelled" : "https://schema.org/EventScheduled",
    location: { "@type": "VirtualLocation", url }, organizer: { "@type": "Organization", name: SITE, url: siteUrl() },
    offers: { "@type": "Offer", price: ((s.pricePaise ?? 0) / 100).toFixed(2), priceCurrency: "INR", url, availability: "https://schema.org/InStock" },
  };
}

"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";

/** Drops query strings and fragments: links such as password reset and email verification carry one-time tokens. */
function stripQuery(event: BeforeSendEvent): BeforeSendEvent {
  const url = new URL(event.url);
  return { ...event, url: `${url.origin}${url.pathname}` };
}

/** Vercel Web Analytics: cookieless page views (no consent needed), recorded only on Vercel deployments. */
export function SiteAnalytics() {
  return <Analytics beforeSend={stripQuery} />;
}

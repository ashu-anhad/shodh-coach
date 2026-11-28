import type { MetadataRoute } from "next";

import { siteUrl } from "~/server/seo";

/** Public pages may be crawled. Accounts, learning, the studio, the admin area, the API and development tools may not. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/admin", "/studio", "/dev/", "/dashboard", "/my-roadmap", "/account", "/notifications", "/learn/", "/checkout", "/orders", "/membership", "/certificates", "/sessions", "/doubts", "/mentoring", "/tickets", "/onboarding", "/login", "/signup", "/cart"] }],
    sitemap: `${siteUrl()}/sitemap.xml`,
    host: siteUrl(),
  };
}

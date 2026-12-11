/**
 * Response headers for every page and API route (SEC-01, SEC-04). The content security policy has no nonces, so pages
 * stay static and cacheable (Next.js guide "Without Nonces"); scripts are limited to this site, Razorpay Checkout,
 * Vercel's analytics script and YouTube's player API, frames to Razorpay and YouTube's privacy-enhanced player, and nothing
 * may frame the site, post forms elsewhere, or change the base URL.
 */
export function contentSecurityPolicy(dev: boolean): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : []), "https://checkout.razorpay.com", "https://va.vercel-scripts.com", "https://www.youtube.com"],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", "https://i.ytimg.com", "https://*.razorpay.com"],
    "font-src": ["'self'", "data:"],
    // Razorpay's checkout calls. (YouTube streams inside its own frame, so it needs no connection from our pages.)
    "connect-src": ["'self'", ...(dev ? ["ws:"] : []), "https://*.razorpay.com"],
    "media-src": ["'self'", "blob:"],
    "worker-src": ["'self'", "blob:"],
    "frame-src": ["https://*.razorpay.com", "https://www.youtube-nocookie.com", "https://www.youtube.com"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  const policy = Object.entries(directives).map(([name, values]) => `${name} ${values.join(" ")}`);
  if (!dev) policy.push("upgrade-insecure-requests");
  return policy.join("; ");
}

export function securityHeaders(dev: boolean): { key: string; value: string }[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(dev) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self \"https://checkout.razorpay.com\" \"https://api.razorpay.com\")" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
    ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
  ];
}

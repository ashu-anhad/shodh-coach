/**
 * Response headers for every page and API route (SEC-01, SEC-04). The content security policy has no nonces, so pages
 * stay static and cacheable (Next.js guide "Without Nonces"); scripts are limited to this site, Razorpay Checkout and
 * Vercel's analytics script, and nothing may frame the site, post forms elsewhere, or change the base URL.
 */
export function contentSecurityPolicy(dev: boolean): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : []), "https://checkout.razorpay.com", "https://va.vercel-scripts.com"],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", "https://image.mux.com", "https://*.razorpay.com"],
    "font-src": ["'self'", "data:"],
    // Mux streams and its playback analytics, Mux direct uploads (Google Cloud Storage), Razorpay's checkout calls.
    "connect-src": ["'self'", ...(dev ? ["ws:"] : []), "https://*.mux.com", "https://*.litix.io", "https://storage.googleapis.com", "https://*.razorpay.com"],
    "media-src": ["'self'", "blob:", "https://*.mux.com"],
    "worker-src": ["'self'", "blob:"],
    "frame-src": ["https://*.razorpay.com"],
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

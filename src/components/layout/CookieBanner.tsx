"use client";

import Link from "next/link";

import { Button } from "~/components/ui/Button";
import { setConsent, useCookieConsent } from "~/lib/consent";

/** Asks once for analytics consent (FR-WEB-13, LEG-07). */
export function CookieBanner() {
  const consent = useCookieConsent();
  if (consent !== null) return null; // undefined while hydrating, or already chosen

  return (
    <section
      aria-labelledby="cookie-banner-title"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-neutral-200 bg-white p-4 shadow-[0_-4px_12px_rgba(15,23,42,0.08)]"
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-3 md:flex-row md:items-center md:pl-12">
        <div className="flex-1">
          <h2 id="cookie-banner-title" className="font-sans text-base font-semibold">Cookies</h2>
          <p className="text-sm text-muted">
            We use essential cookies to run the site. With your permission we also use analytics cookies to improve it.{" "}
            <Link href="/legal/cookies" className="text-accent-800 underline">Cookie policy</Link>
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setConsent("rejected")}>Reject</Button>
          <Button onClick={() => setConsent("accepted")}>Accept</Button>
        </div>
      </div>
    </section>
  );
}

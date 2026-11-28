"use client";

import { useRouter } from "next/navigation";

import { Button } from "~/components/ui/Button";
import { API_MODE } from "~/lib/api/mode";

/** Messages for the reasons the Google callback sends back to the login page (`/login?error=...`). */
export const GOOGLE_ERRORS: Record<string, string> = {
  google_cancelled: "Google sign-in was cancelled.",
  google_failed: "Google sign-in did not complete. Please try again.",
  google_unavailable: "Google sign-in is not available yet. Log in with your email or a mobile OTP.",
  google_unverified: "Google has not verified this email address.",
  account_blocked: "Your account is blocked. Contact support.",
};

/** In API mode a full-page visit to the server, which sends the browser to Google; in demo mode the prototype's chooser. */
export function GoogleButton() {
  const router = useRouter();
  function go() {
    const next = new URLSearchParams(window.location.search).get("next");
    const query = next ? `?next=${encodeURIComponent(next)}` : "";
    if (!API_MODE) return router.push(`/login/google${query}`);
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- an API route that redirects to Google, not a page
    window.location.assign(`/api/auth/google/start${query}`);
  }
  return <Button type="button" variant="secondary" fullWidth onClick={go}>Continue with Google</Button>;
}

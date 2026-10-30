import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { Button } from "~/components/ui/Button";
import { setConsent, useCookieConsent } from "~/lib/consent";

/** Asks once for analytics consent. Module 04 adds "Manage" and loads GA4 only after "Accept". */
export function CookieBanner() {
  const { t } = useTranslation();
  const consent = useCookieConsent();
  if (consent !== null) return null; // undefined while hydrating, or already chosen

  return (
    <section
      aria-labelledby="cookie-banner-title"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-neutral-200 bg-white p-4 shadow-[0_-4px_12px_rgba(15,23,42,0.08)]"
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-3 md:flex-row md:items-center">
        <div className="flex-1">
          <h2 id="cookie-banner-title" className="font-sans text-base font-semibold">
            {t("cookies.title")}
          </h2>
          <p className="text-sm text-muted">
            {t("cookies.message")}{" "}
            <Link to="/legal/cookies" className="text-accent-800 underline">
              {t("cookies.policy")}
            </Link>
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setConsent("rejected")}>
            {t("cookies.reject")}
          </Button>
          <Button onClick={() => setConsent("accepted")}>{t("cookies.accept")}</Button>
        </div>
      </div>
    </section>
  );
}

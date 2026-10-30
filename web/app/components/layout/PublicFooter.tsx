import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { site } from "~/config/site";

const LEGAL = [
  { to: "/legal/terms", key: "footer.terms" },
  { to: "/legal/privacy", key: "footer.privacy" },
  { to: "/legal/refund", key: "footer.refund" },
  { to: "/legal/academic-integrity", key: "footer.academicIntegrity" },
  { to: "/legal/cookies", key: "footer.cookies" },
] as const;

const COMPANY = [
  { to: "/about", key: "nav.about" },
  { to: "/contact", key: "nav.contact" },
  { to: "/pricing", key: "nav.pricing" },
] as const;

const linkClass = "inline-flex min-h-tap items-center text-sm text-neutral-200 underline-offset-4 hover:underline";

export function PublicFooter() {
  const { t } = useTranslation();
  return (
    <footer className="mt-auto bg-neutral-900 text-white">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="font-display text-xl font-semibold">{t("siteName")}</p>
          <p className="mt-2 text-sm text-neutral-200">{t("tagline")}</p>
        </div>
        <nav aria-label={t("footer.company")}>
          <h2 className="font-sans text-sm font-semibold text-white">{t("footer.company")}</h2>
          <ul className="mt-2">
            {COMPANY.map((l) => (
              <li key={l.to}>
                <Link to={l.to} className={linkClass}>
                  {t(l.key)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label={t("footer.legal")}>
          <h2 className="font-sans text-sm font-semibold text-white">{t("footer.legal")}</h2>
          <ul className="mt-2">
            {LEGAL.map((l) => (
              <li key={l.to}>
                <Link to={l.to} className={linkClass}>
                  {t(l.key)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div>
          {/* LEG-01 / LEG-05: grievance officer published on the site. */}
          <h2 className="font-sans text-sm font-semibold text-white">{t("footer.grievance")}</h2>
          <p className="mt-2 text-sm text-neutral-200">
            {t("footer.grievanceText", { name: site.grievanceOfficer.name })}
          </p>
          <a href={`mailto:${site.grievanceOfficer.email}`} className={linkClass}>
            {site.grievanceOfficer.email}
          </a>
        </div>
      </div>
      <div className="border-t border-neutral-700">
        <p className="mx-auto max-w-6xl px-4 py-4 text-sm text-neutral-200">
          {t("footer.copyright", { year: new Date().getFullYear() })}
        </p>
      </div>
    </footer>
  );
}

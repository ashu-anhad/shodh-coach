import { Link } from "react-router";
import { useTranslation } from "react-i18next";

export function Logo({ to = "/" }: { to?: string }) {
  const { t } = useTranslation();
  return (
    <Link to={to} className="inline-flex min-h-tap items-center gap-2 font-display text-xl font-semibold text-text">
      <span aria-hidden="true" className="inline-flex size-8 items-center justify-center rounded-md bg-accent text-base text-accent-fg">
        OA
      </span>
      {t("siteName")}
    </Link>
  );
}

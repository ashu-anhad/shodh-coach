import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** Stand-in for pages that later modules build. */
export function PlaceholderPage({ title, module, children }: { title: string; module: string; children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <section className="mx-auto w-full max-w-5xl px-4 py-10">
      <h1 className="text-3xl font-semibold">{title}</h1>
      <p className="mt-3 text-muted">
        {t("comingSoon")} <span className="sr-only">(module {module})</span>
      </p>
      {children}
    </section>
  );
}

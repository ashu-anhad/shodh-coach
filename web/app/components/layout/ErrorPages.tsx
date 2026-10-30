import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { isRouteErrorResponse } from "react-router";

import { Button } from "~/components/ui/Button";
import { reportError } from "~/lib/sentry";

function StatusPage({
  code,
  title,
  message,
  children,
}: {
  code: string;
  title: string;
  message: string;
  children: React.ReactNode;
}) {
  return (
    <main id="main" className="mx-auto flex min-h-[60vh] max-w-xl flex-col justify-center px-4 py-16 text-center">
      <p className="text-sm font-semibold tracking-wide text-accent-800">{code}</p>
      <h1 className="mt-2 text-3xl font-semibold sm:text-4xl">{title}</h1>
      <p className="mt-4 text-muted">{message}</p>
      <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">{children}</div>
    </main>
  );
}

export function NotFoundPage() {
  const { t } = useTranslation("errors");
  return (
    <StatusPage code="404" title={t("notFound.title")} message={t("notFound.message")}>
      <Button to="/courses">{t("notFound.courses")}</Button>
      <Button to="/roadmap" variant="secondary">
        {t("notFound.roadmap")}
      </Button>
    </StatusPage>
  );
}

export function ForbiddenPage() {
  const { t } = useTranslation("errors");
  return (
    <StatusPage code="403" title={t("forbidden.title")} message={t("forbidden.message")}>
      <Button to="/dashboard">{t("forbidden.dashboard")}</Button>
      <Button to="/" variant="secondary">
        {t("forbidden.home")}
      </Button>
    </StatusPage>
  );
}

export function ServerErrorPage({ error }: { error?: unknown }) {
  const { t } = useTranslation("errors");
  useEffect(() => {
    if (error !== undefined) reportError(error);
  }, [error]);
  return (
    <StatusPage code="500" title={t("server.title")} message={t("server.message")}>
      <Button onClick={() => window.location.reload()}>{t("server.retry")}</Button>
      <Button to="/" variant="secondary" reloadDocument>
        {t("server.home")}
      </Button>
    </StatusPage>
  );
}

/** Picks the right status page for a route error (404, 403, anything else → 500). */
export function RouteErrorPage({ error }: { error: unknown }) {
  if (isRouteErrorResponse(error)) {
    if (error.status === 404) return <NotFoundPage />;
    if (error.status === 403) return <ForbiddenPage />;
  }
  return <ServerErrorPage error={error} />;
}

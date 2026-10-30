import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/sessions";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Live sessions", path: "/sessions", noIndex: true });
}

export default function Sessions() {
  const { t } = useTranslation("app");
  return <PlaceholderPage title={t("sessions.title")} module="09" />;
}

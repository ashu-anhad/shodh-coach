import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/live";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Live sessions", path: "/live" });
}

export default function Live() {
  const { t } = useTranslation("public");
  return <PlaceholderPage title={t("live.title")} module="09" />;
}

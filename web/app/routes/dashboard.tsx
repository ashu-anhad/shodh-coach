import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/dashboard";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Dashboard", path: "/dashboard", noIndex: true });
}

export default function Dashboard() {
  const { t } = useTranslation("app");
  return <PlaceholderPage title={t("dashboard.title")} module="06" />;
}

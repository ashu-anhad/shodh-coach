import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/pricing";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Pricing", path: "/pricing" });
}

export default function Pricing() {
  const { t } = useTranslation("public");
  return <PlaceholderPage title={t("pricing.title")} module="04" />;
}

import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/bundle";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Bundle", path: "/bundles" });
}

export default function Bundle() {
  const { t } = useTranslation("public");
  return <PlaceholderPage title={t("bundle.title")} module="04" />;
}

import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/roadmap";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "PhD roadmap", path: "/roadmap" });
}

export default function Roadmap() {
  const { t } = useTranslation("public");
  return <PlaceholderPage title={t("roadmap.title")} module="03" />;
}

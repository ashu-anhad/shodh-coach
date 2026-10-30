import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/legal";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Legal", path: "/legal" });
}

export default function Legal() {
  const { t } = useTranslation("public");
  return <PlaceholderPage title={t("legal.title")} module="04" />;
}

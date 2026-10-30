import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/about";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "About us", path: "/about" });
}

export default function About() {
  const { t } = useTranslation("public");
  return <PlaceholderPage title={t("about.title")} module="04" />;
}

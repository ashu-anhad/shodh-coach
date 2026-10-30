import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/course";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Course", path: "/courses" });
}

export default function Course() {
  const { t } = useTranslation("public");
  return <PlaceholderPage title={t("course.title")} module="04" />;
}

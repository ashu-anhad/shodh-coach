import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/courses";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Courses", path: "/courses" });
}

export default function Courses() {
  const { t } = useTranslation("public");
  return <PlaceholderPage title={t("courses.title")} module="04" />;
}

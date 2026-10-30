import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/my-roadmap";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "My roadmap", path: "/my-roadmap", noIndex: true });
}

export default function MyRoadmap() {
  const { t } = useTranslation("app");
  return <PlaceholderPage title={t("myRoadmap.title")} module="03" />;
}

import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/learn";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Lesson", path: "/learn", noIndex: true });
}

export default function Learn() {
  const { t } = useTranslation("app");
  return <PlaceholderPage title={t("learn.title")} module="06" />;
}

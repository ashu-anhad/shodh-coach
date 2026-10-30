import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/onboarding";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Tell us about your PhD", path: "/onboarding", noIndex: true });
}

export default function Onboarding() {
  const { t } = useTranslation("app");
  return <PlaceholderPage title={t("onboarding.title")} module="03" />;
}

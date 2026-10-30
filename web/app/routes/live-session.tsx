import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/live-session";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Live session", path: "/live" });
}

export default function LiveSession() {
  const { t } = useTranslation("public");
  return <PlaceholderPage title={t("liveSession.title")} module="09" />;
}

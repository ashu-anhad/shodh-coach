import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/verify";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Verify a certificate", path: "/verify", noIndex: true });
}

export default function Verify() {
  const { t } = useTranslation("public");
  return <PlaceholderPage title={t("verify.title")} module="08" />;
}

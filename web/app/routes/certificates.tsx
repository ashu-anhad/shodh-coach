import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/certificates";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Certificates", path: "/certificates", noIndex: true });
}

export default function Certificates() {
  const { t } = useTranslation("app");
  return <PlaceholderPage title={t("certificates.title")} module="08" />;
}

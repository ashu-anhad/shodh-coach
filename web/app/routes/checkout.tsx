import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/checkout";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Checkout", path: "/checkout", noIndex: true });
}

export default function Checkout() {
  const { t } = useTranslation("app");
  return <PlaceholderPage title={t("checkout.title")} module="07" />;
}

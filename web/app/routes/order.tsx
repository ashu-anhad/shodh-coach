import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/order";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Order", path: "/orders", noIndex: true });
}

export default function Order() {
  const { t } = useTranslation("app");
  return <PlaceholderPage title={t("order.title")} module="07" />;
}

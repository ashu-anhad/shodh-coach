import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/orders";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Orders", path: "/orders", noIndex: true });
}

export default function Orders() {
  const { t } = useTranslation("app");
  return <PlaceholderPage title={t("orders.title")} module="07" />;
}

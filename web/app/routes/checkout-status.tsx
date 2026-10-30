import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/checkout-status";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Payment status", path: "/checkout", noIndex: true });
}

export default function CheckoutStatus() {
  const { t } = useTranslation("app");
  return <PlaceholderPage title={t("checkoutStatus.title")} module="07" />;
}

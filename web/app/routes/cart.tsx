import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/cart";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Your cart", path: "/cart", noIndex: true });
}

export default function Cart() {
  const { t } = useTranslation("public");
  return <PlaceholderPage title={t("cart.title")} module="07" />;
}

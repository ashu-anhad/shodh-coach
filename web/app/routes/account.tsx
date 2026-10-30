import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/account";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Account", path: "/account", noIndex: true });
}

export default function Account() {
  const { t } = useTranslation("app");
  return <PlaceholderPage title={t("account.title")} module="02" />;
}

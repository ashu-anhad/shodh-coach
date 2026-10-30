import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/admin-home";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Admin", path: "/admin", noIndex: true });
}

// Covers /admin and everything under it until module 11 builds the real admin pages.
export default function AdminHome() {
  const { t } = useTranslation("admin");
  return <PlaceholderPage title={t("title")} module="11" />;
}

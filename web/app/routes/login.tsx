import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/login";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Log in", path: "/login", noIndex: true });
}

export default function Login() {
  const { t } = useTranslation("auth");
  return <PlaceholderPage title={t("login.title")} module="02" />;
}

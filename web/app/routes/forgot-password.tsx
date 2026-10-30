import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/forgot-password";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Forgot your password?", path: "/forgot-password", noIndex: true });
}

export default function ForgotPassword() {
  const { t } = useTranslation("auth");
  return <PlaceholderPage title={t("forgotPassword.title")} module="02" />;
}

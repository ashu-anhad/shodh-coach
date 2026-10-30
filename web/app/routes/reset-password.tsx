import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/reset-password";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Choose a new password", path: "/reset-password", noIndex: true });
}

export default function ResetPassword() {
  const { t } = useTranslation("auth");
  return <PlaceholderPage title={t("resetPassword.title")} module="02" />;
}

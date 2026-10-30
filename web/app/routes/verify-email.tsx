import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/verify-email";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Verify your email", path: "/verify-email", noIndex: true });
}

export default function VerifyEmail() {
  const { t } = useTranslation("auth");
  return <PlaceholderPage title={t("verifyEmail.title")} module="02" />;
}

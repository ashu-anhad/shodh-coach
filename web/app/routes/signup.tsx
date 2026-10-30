import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/signup";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Create your account", path: "/signup", noIndex: true });
}

export default function Signup() {
  const { t } = useTranslation("auth");
  return <PlaceholderPage title={t("signup.title")} module="02" />;
}

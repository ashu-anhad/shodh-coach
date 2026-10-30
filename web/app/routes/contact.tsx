import { useTranslation } from "react-i18next";

import { PlaceholderPage } from "~/components/layout/PlaceholderPage";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/contact";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Contact us", path: "/contact" });
}

export default function Contact() {
  const { t } = useTranslation("public");
  return <PlaceholderPage title={t("contact.title")} module="04" />;
}

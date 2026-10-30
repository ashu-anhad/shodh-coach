import { NotFoundPage } from "~/components/layout/ErrorPages";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/not-found";

export function meta(_: Route.MetaArgs) {
  return buildMeta({ title: "Page not found", path: "/404", noIndex: true });
}

export default function NotFoundRoute() {
  return <NotFoundPage />;
}

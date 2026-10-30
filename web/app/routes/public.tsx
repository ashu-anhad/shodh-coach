import { Outlet } from "react-router";

import { CookieBanner } from "~/components/layout/CookieBanner";
import { RouteErrorPage } from "~/components/layout/ErrorPages";
import { PublicFooter } from "~/components/layout/PublicFooter";
import { PublicHeader } from "~/components/layout/PublicHeader";
import { MAIN_ID } from "~/components/layout/SkipLink";
import { WhatsAppButton } from "~/components/layout/WhatsAppButton";

/** Public marketing shell: header, footer, WhatsApp button and cookie banner. */
export default function PublicLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader />
      <main id={MAIN_ID} className="flex flex-1 flex-col">
        <Outlet />
      </main>
      <PublicFooter />
      <WhatsAppButton />
      <CookieBanner />
    </div>
  );
}

// Keep the public chrome around errors on these routes. RouteErrorPage brings its own <main>.
export function ErrorBoundary({ error }: { error: unknown }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader />
      <RouteErrorPage error={error} />
      <PublicFooter />
    </div>
  );
}

import { CookieBanner } from "~/components/layout/CookieBanner";
import { PublicFooter } from "~/components/layout/PublicFooter";
import { PublicHeader } from "~/components/layout/PublicHeader";
import { MAIN_ID } from "~/components/layout/SkipLink";
import { SiteBanner } from "~/components/layout/SiteBanner";
import { WhatsAppButton } from "~/components/layout/WhatsAppButton";

/** Public marketing shell: header, footer, WhatsApp button and cookie banner. */
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteBanner />
      <PublicHeader />
      <main id={MAIN_ID} className="flex flex-1 flex-col">{children}</main>
      <PublicFooter />
      <WhatsAppButton />
      <CookieBanner />
    </div>
  );
}

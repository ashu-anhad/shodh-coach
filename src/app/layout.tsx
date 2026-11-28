import "@fontsource-variable/inter";
import "@fontsource-variable/fraunces";
import "@fontsource-variable/sora";
import "./globals.css";

import type { Metadata, Viewport } from "next";

import { DemoBar } from "~/components/layout/DemoBar";
import { DataGate } from "~/components/layout/DataGate";
import { siteUrl } from "~/server/seo";
import { MaintenanceGate } from "~/components/layout/MaintenanceGate";
import { Toaster } from "~/components/ui/Toast";
import { SkipLink } from "~/components/layout/SkipLink";

export const viewport: Viewport = { themeColor: "#0B4F5C" };

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: "ShodhCoach", template: "%s | ShodhCoach" },
  description: "Learning and support for PhD scholars in India.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <SkipLink />
        <MaintenanceGate><DataGate>{children}</DataGate></MaintenanceGate>
        <Toaster />
        <DemoBar />
      </body>
    </html>
  );
}

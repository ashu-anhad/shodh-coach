"use client";

import { loadPublic, usePublicState } from "~/lib/api/client";
import { API_MODE } from "~/lib/api/mode";
import { Button } from "~/components/ui/Button";
import { FullPageSpinner } from "./FullPageSpinner";

/** In API mode, holds the page back until the catalogue has loaded, so lists are never empty or "not found" by mistake. */
export function DataGate({ children }: { children: React.ReactNode }) {
  const state = usePublicState();
  if (!API_MODE || state === "ready") return <>{children}</>;
  if (state === "error") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
        <h1 className="text-2xl font-semibold">We could not load the page</h1>
        <p className="max-w-md text-muted">Check your connection and try again.</p>
        <Button onClick={() => void loadPublic()}>Try again</Button>
      </div>
    );
  }
  return <FullPageSpinner />;
}

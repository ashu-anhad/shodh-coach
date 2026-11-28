"use client";

import { useStoreHydration } from "~/lib/hooks";

/** Loads the saved prototype data after the first render. Mounted once in the root layout. */
export function StoreHydrator() {
  useStoreHydration();
  return null;
}

"use client";

import { z } from "zod";

// Zod normally probes `new Function` to speed up parsing; the content security policy forbids eval, and the probe
// would be reported as a violation on every form page. Jitless parsing is plenty fast for forms.
z.config({ jitless: true });

/** Browser-wide setup that must run before any page code. Renders nothing. */
export function ClientSetup() {
  return null;
}

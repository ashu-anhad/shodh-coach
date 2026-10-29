import type { Config } from "@react-router/dev/config";

export default {
  // SPA with build-time pre-rendering of public pages (NFR-20).
  ssr: false,
  // Module 04 adds the public routes (home, catalogue, course and bundle pages) here.
  async prerender() {
    return ["/"];
  },
} satisfies Config;

import type { NextConfig } from "next";

import { securityHeaders } from "./src/config/securityHeaders";

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders(process.env.NODE_ENV !== "production") }];
  },
  reactStrictMode: true,
  // The API-mode browser test runs its own dev server beside yours, so it needs its own build folder.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  // Used only for the in-memory development database.
  serverExternalPackages: ["@electric-sql/pglite", "@node-rs/argon2"],
  // The dev-only "N" badge would sit on top of the prototype controls button.
  devIndicators: false,
};

export default nextConfig;

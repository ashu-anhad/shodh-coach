/**
 * "demo" (the default): everything runs on sample data in the browser. "api": the pages call the real backend.
 * Set NEXT_PUBLIC_MODE=api to switch; it is read at build time.
 */
export const API_MODE = process.env.NEXT_PUBLIC_MODE === "api";

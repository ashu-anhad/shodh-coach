import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
  resolve: {
    tsconfigPaths: true,
  },
  server: {
    port: 5173,
    strictPort: true,
    // Same origin as the API: the browser only ever talks to :5173 (no CORS).
    proxy: {
      "/api": { target: "http://localhost:8000", changeOrigin: false },
    },
  },
});

import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ShodhCoach",
    short_name: "ShodhCoach",
    description: "Learning and support for PhD scholars in India.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#0B4F5C",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}

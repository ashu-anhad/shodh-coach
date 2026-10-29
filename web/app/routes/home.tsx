import { useQuery } from "@tanstack/react-query";

import { api } from "~/lib/api/client";
import type { Route } from "./+types/home";

export function meta(_: Route.MetaArgs) {
  return [
    { title: "One Academy" },
    { name: "description", content: "Learning and support for PhD scholars in India." },
  ];
}

// Placeholder until module 04 builds the public home page.
export default function Home() {
  const health = useQuery({
    queryKey: ["health"],
    queryFn: async () => {
      const { data, error } = await api.GET("/api/health");
      if (error) throw error;
      return data;
    },
  });

  return (
    <main className="mx-auto max-w-2xl p-6 pt-16">
      <h1 className="text-3xl font-semibold">One Academy</h1>
      <p className="mt-2 text-gray-600">Learning and support for PhD scholars in India.</p>
      <p className="mt-6 text-sm" role="status">
        API:{" "}
        {health.isPending ? "checking…" : health.isSuccess ? health.data.status : "unavailable"}
      </p>
    </main>
  );
}

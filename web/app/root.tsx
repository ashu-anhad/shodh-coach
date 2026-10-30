import "~/lib/i18n";

import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import { Links, Meta, Outlet, Scripts, ScrollRestoration, useNavigate } from "react-router";

import type { Route } from "./+types/root";
import "./app.css";
import { RouteErrorPage } from "~/components/layout/ErrorPages";
import { SkipLink } from "~/components/layout/SkipLink";
import { Toaster } from "~/components/ui/Toast";
import { isProtectedPath, loginUrl } from "~/lib/auth";
import { queryClient, setUnauthorizedHandler } from "~/lib/query";
import { initSentry } from "~/lib/sentry";

initSentry();

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        <SkipLink />
        {children}
        <Toaster />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  const navigate = useNavigate();
  // A 401 from any query on a protected route sends the user to login with a `next` back here.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      const { pathname, search } = window.location;
      if (isProtectedPath(pathname)) navigate(loginUrl(pathname + search));
    });
  }, [navigate]);

  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
    </QueryClientProvider>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <RouteErrorPage error={error} />;
}

export function HydrateFallback() {
  return null;
}

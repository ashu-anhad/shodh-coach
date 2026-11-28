import { Button } from "~/components/ui/Button";

function StatusPage({ code, title, message, children }: { code: string; title: string; message: string; children: React.ReactNode }) {
  return (
    <main id="main" className="mx-auto flex min-h-[60vh] max-w-xl flex-col justify-center px-4 py-16 text-center">
      <p className="text-sm font-semibold tracking-wide text-accent-800">{code}</p>
      <h1 className="mt-2 text-3xl font-semibold sm:text-4xl">{title}</h1>
      <p className="mt-4 text-muted">{message}</p>
      <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">{children}</div>
    </main>
  );
}

export function NotFoundPage() {
  return (
    <StatusPage code="404" title="Page not found" message="We couldn't find the page you were looking for.">
      <Button href="/courses">Browse courses</Button>
      <Button href="/roadmap" variant="secondary">See the PhD roadmap</Button>
    </StatusPage>
  );
}

export function ForbiddenPage() {
  return (
    <StatusPage code="403" title="You don't have access to this page" message="Your account doesn't have permission to open this page. If you think this is a mistake, contact your administrator.">
      <Button href="/dashboard">Go to your dashboard</Button>
      <Button href="/" variant="secondary">Go to the home page</Button>
    </StatusPage>
  );
}

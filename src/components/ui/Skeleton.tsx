import { cn } from "~/lib/cn";

/** Placeholder block while content loads. Hidden from assistive tech; pair with a Spinner or `aria-busy`. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("animate-pulse rounded-md bg-neutral-200 motion-reduce:animate-none", className ?? "h-4 w-full")} />;
}

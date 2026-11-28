import Link from "next/link";

export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="inline-flex min-h-tap items-center gap-2 font-display text-xl font-semibold text-text">
      <span aria-hidden="true" className="inline-flex size-8 items-center justify-center rounded-md bg-accent text-base text-accent-fg">
        OA
      </span>
      One Academy
    </Link>
  );
}

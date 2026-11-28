import Link from "next/link";

export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="inline-flex min-h-tap items-center gap-1.5 font-display text-lg font-semibold text-text sm:gap-2 sm:text-xl">
      <span aria-hidden="true" className="inline-flex size-8 items-center justify-center rounded-md bg-accent text-base text-accent-fg">
        SC
      </span>
      ShodhCoach
    </Link>
  );
}

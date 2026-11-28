import Image from "next/image";
import Link from "next/link";

import mark from "~/assets/shodhcoach-mark.svg";

/** The ShodhCoach mark with the name as text, so it stays crisp, translatable and readable to screen readers. */
export function Logo({ href = "/", size = "md" }: { href?: string; size?: "md" | "lg" }) {
  return (
    <Link href={href} className="inline-flex min-h-tap items-center gap-1.5 font-brand text-lg text-brand sm:gap-2 sm:text-xl">
      <Image src={mark} alt="" width={size === "lg" ? 44 : 34} height={size === "lg" ? 44 : 34} priority />
      <span className="tracking-tight"><span className="font-bold">Shodh</span><span className="font-normal">Coach</span></span>
    </Link>
  );
}

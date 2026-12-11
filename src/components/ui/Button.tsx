import Link, { type LinkProps } from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";

import { cn } from "~/lib/cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "marigold" | "onDark";
export type ButtonSize = "sm" | "md" | "lg";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-accent text-accent-fg hover:bg-accent-700",
  secondary: "border border-border bg-white text-text hover:bg-neutral-100",
  ghost: "text-accent-800 hover:bg-accent-50",
  danger: "bg-danger text-white hover:bg-danger-700",
  /** The main action on a teal brand band. */
  marigold: "bg-highlight text-highlight-fg shadow-md hover:brightness-105",
  /** A second action on a teal brand band. */
  onDark: "border border-white/60 bg-white/10 text-white hover:bg-white/20",
};

// Every size keeps the 44px minimum tap target; `sm` is only tighter horizontally and in text size.
const SIZES: Record<ButtonSize, string> = {
  sm: "min-h-tap px-3 text-sm",
  md: "min-h-tap px-4 text-base",
  lg: "min-h-12 px-6 text-lg",
};

export function buttonClasses({
  variant = "primary",
  size = "md",
  fullWidth,
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
}) {
  return cn(
    "inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors",
    "disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60",
    VARIANTS[variant],
    SIZES[size],
    fullWidth && "w-full",
    className,
  );
}

interface CommonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  loading?: boolean;
  children: ReactNode;
  className?: string;
}

type AsButton = CommonProps & ButtonHTMLAttributes<HTMLButtonElement> & { href?: undefined };
type AsLink = CommonProps &
  Omit<LinkProps, "className" | "children"> &
  Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, keyof LinkProps | "className" | "children">;

function LoadingSpinner() {
  return (
    <svg className="size-4 animate-spin motion-reduce:animate-none" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="4" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

/** Button; renders a Next.js `<Link>` when given `href`. */
export function Button(props: AsButton | AsLink) {
  const { variant, size, fullWidth, loading, className, children, ...rest } = props;
  const classes = buttonClasses({ variant, size, fullWidth, className });
  const content = (
    <>
      {loading && <LoadingSpinner />}
      {children}
    </>
  );

  if (rest.href !== undefined) {
    return (
      <Link {...(rest as Omit<AsLink, keyof CommonProps>)} className={classes}>
        {content}
      </Link>
    );
  }

  const { type = "button", disabled, ...buttonRest } = rest as Omit<AsButton, keyof CommonProps>;
  return (
    <button
      {...buttonRest}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={classes}
    >
      {content}
    </button>
  );
}

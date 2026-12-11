import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(process.cwd(), "src/styles/tokens.css"), "utf8");

function token(name: string): string {
  const match = css.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!match) throw new Error(`token --${name} not found`);
  const value = match[1].trim();
  const ref = value.match(/^var\(--([\w-]+)\)$/);
  return ref ? token(ref[1]) : value;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// Every text-on-background pairing the components use. Add a pair here when adding one in the UI.
const TEXT_PAIRS: [string, string][] = [
  ["oa-text", "oa-bg"],
  ["oa-text", "oa-surface"],
  ["oa-text-muted", "oa-bg"],
  ["oa-text-muted", "oa-surface"],
  ["oa-neutral-500", "oa-bg"],
  ["oa-neutral-700", "oa-neutral-100"],
  ["oa-accent-600", "oa-bg"],
  ["oa-accent-700", "oa-bg"],
  ["oa-accent-fg", "oa-accent-600"],
  ["oa-accent-fg", "oa-accent-700"],
  ["oa-accent-800", "oa-accent-50"],
  ["oa-accent-800", "oa-accent-100"],
  ["oa-accent-800", "oa-accent-200"],
  ["oa-highlight-fg", "oa-highlight"],
  ["oa-text", "oa-accent-50"],
  ["oa-accent-800", "oa-bg"],
  ["oa-accent-600", "oa-surface"],
  ["oa-rose-800", "oa-rose-50"],
  ["oa-text", "oa-highlight-50"],
  ["oa-text-muted", "oa-highlight-50"],
  ["oa-highlight-fg", "oa-highlight-50"],
  ["oa-text-muted", "oa-neutral-100"],
  ["oa-neutral-0", "oa-success-600"],
  ["oa-success-600", "oa-bg"],
  ["oa-success-800", "oa-success-50"],
  ["oa-neutral-0", "oa-warning-600"],
  ["oa-warning-600", "oa-bg"],
  ["oa-warning-800", "oa-warning-50"],
  ["oa-neutral-0", "oa-danger-600"],
  ["oa-neutral-0", "oa-danger-700"],
  ["oa-danger-600", "oa-bg"],
  ["oa-danger-800", "oa-danger-50"],
  ["oa-neutral-0", "oa-neutral-900"],
  ["oa-neutral-200", "oa-neutral-900"],
];

describe("design tokens", () => {
  it.each(TEXT_PAIRS)("%s on %s meets WCAG AA (4.5:1)", (fg, bg) => {
    expect(contrast(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it("focus ring and borders of form controls reach 3:1 against the page (non-text contrast)", () => {
    expect(contrast(token("oa-focus"), token("oa-bg"))).toBeGreaterThanOrEqual(3);
    expect(contrast(token("oa-neutral-500"), token("oa-bg"))).toBeGreaterThanOrEqual(3);
  });
});

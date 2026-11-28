/**
 * One JSON line per event on stdout or stderr, so Vercel's log search can filter by `event`, `requestId` or `level`.
 * Never pass personal data or secrets here: ids, routes, counts and error messages only.
 */
export type LogLevel = "info" | "warn" | "error";

export function log(level: LogLevel, event: string, fields: Record<string, unknown> = {}) {
  const line = JSON.stringify({ level, event, time: new Date().toISOString(), ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export function errorFields(e: unknown): { error: string; errorName?: string; stack?: string } {
  if (!(e instanceof Error)) return { error: String(e) };
  return { error: e.message, errorName: e.name, stack: e.stack?.split("\n").slice(0, 8).join("\n") };
}

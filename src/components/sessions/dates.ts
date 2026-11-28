/** Day keys ("2026-12-03") in a given time zone, and calendar maths on those keys. */
export const dayKey = (iso: string | number | Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

const utc = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const toKey = (d: Date) => d.toISOString().slice(0, 10);

export const addDays = (key: string, n: number) => toKey(new Date(utc(key).getTime() + n * 86400e3));
export const startOfWeek = (key: string) => addDays(key, -utc(key).getUTCDay()); // Sunday first
export const monthOf = (key: string) => key.slice(0, 7);
export const addMonths = (key: string, n: number) => {
  const d = utc(`${monthOf(key)}-01`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return toKey(d);
};

/** Cells for a month grid: leading blanks, then every day key. */
export function monthCells(key: string): (string | null)[] {
  const first = utc(`${monthOf(key)}-01`);
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return [...Array<null>(first.getUTCDay()).fill(null), ...Array.from({ length: days }, (_, i) => `${monthOf(key)}-${String(i + 1).padStart(2, "0")}`)];
}

export const labelOfDay = (key: string) => new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(utc(key));
export const labelOfMonth = (key: string) => new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(utc(key));

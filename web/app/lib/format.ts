// Number and date formatting goes through Intl with the en-IN locale (NFR-15).
export const LOCALE = "en-IN";
export const DEFAULT_TIME_ZONE = "Asia/Kolkata";

const rupees = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const rupeesWithPaise = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Format integer paise as rupees with Indian grouping: 149900 → "₹1,499", 12345 → "₹123.45". */
export function formatPaise(paise: number): string {
  if (!Number.isInteger(paise)) throw new Error(`paise must be an integer, got ${paise}`);
  return paise % 100 === 0 ? rupees.format(paise / 100) : rupeesWithPaise.format(paise / 100);
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat(LOCALE).format(value);
}

export type DateStyle = "date" | "datetime" | "time";

const STYLE_OPTIONS: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  date: { day: "numeric", month: "short", year: "numeric" },
  datetime: {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  },
  time: { hour: "numeric", minute: "2-digit", timeZoneName: "short" },
};

/** Format a UTC timestamp in the given zone (default IST). */
export function formatDateTime(
  value: string | Date,
  style: DateStyle = "datetime",
  timeZone: string = DEFAULT_TIME_ZONE,
): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat(LOCALE, { ...STYLE_OPTIONS[style], timeZone }).format(date);
}

"use client";

import { createContext, useContext } from "react";

import { type DateStyle, DEFAULT_TIME_ZONE, formatDateTime } from "~/lib/format";

/** The user's time zone. AppLayout provides it from the profile; everywhere else it is IST. */
export const TimeZoneContext = createContext<string>(DEFAULT_TIME_ZONE);

export function useTimeZone() {
  return useContext(TimeZoneContext);
}

export function DateTime({
  value,
  format = "datetime",
  timeZone,
  className,
}: {
  /** ISO 8601 UTC timestamp from the API. */
  value: string | Date;
  format?: DateStyle;
  timeZone?: string;
  className?: string;
}) {
  const contextZone = useTimeZone();
  const iso = typeof value === "string" ? value : value.toISOString();
  return (
    <time dateTime={iso} className={className}>
      {formatDateTime(value, format, timeZone ?? contextZone)}
    </time>
  );
}

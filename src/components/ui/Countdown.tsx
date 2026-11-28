"use client";

import { useEffect, useState } from "react";

/** Time left until `endsAt` as "2d 4h 10m", updating each minute. Renders nothing once it has passed. */
export function Countdown({ endsAt, prefix = "Ends in" }: { endsAt: string; prefix?: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  if (now === null) return null;
  const ms = new Date(endsAt).getTime() - now;
  if (ms <= 0) return null;
  const d = Math.floor(ms / 86400e3);
  const h = Math.floor((ms % 86400e3) / 3600e3);
  const m = Math.floor((ms % 3600e3) / 60e3);
  return <span>{prefix} {d ? `${d}d ` : ""}{h}h {m}m</span>;
}

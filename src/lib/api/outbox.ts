"use client";

import { useEffect, useState } from "react";

import type { MailMessage } from "~/lib/types";
import { API_MODE } from "./mode";

interface Outbox {
  emails: { id: string; to: string; subject: string; text: string }[];
  sms: { to: string; body: string }[];
}

/** Development only: what the server's mock email and SMS providers "sent", as the mailbox page shows it. */
export function useServerOutbox(): MailMessage[] {
  const [items, setItems] = useState<MailMessage[]>([]);
  useEffect(() => {
    if (!API_MODE) return;
    let live = true;
    const load = async () => {
      try {
        const res = await fetch("/api/dev/outbox", { cache: "no-store" });
        if (!res.ok) return;
        const o: Outbox = await res.json();
        const now = new Date().toISOString();
        const link = (text: string) => /https?:\/\/[^/\s]+(\/[^\s]*)/.exec(text)?.[1];
        const mail = o.emails.map((e) => ({ id: e.id, to: e.to, subject: e.subject, body: e.text.replace(/https?:\/\/\S+/g, "").trim(), link: link(e.text), createdAt: now }));
        const sms = o.sms.map((m, i) => ({ id: `sms-${i}`, to: `SMS to ${m.to}`, subject: "SMS", body: m.body, createdAt: now }));
        if (live) setItems([...mail, ...sms].reverse());
      } catch { /* the page keeps its last list */ }
    };
    void load();
    const t = setInterval(load, 2000);
    return () => { live = false; clearInterval(t); };
  }, []);
  return items;
}

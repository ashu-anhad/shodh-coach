import type { EmailMessage, EmailProvider } from "./types";

const API = "https://api.resend.com/emails";

export interface ResendConfig { apiKey: string; from: string; replyTo?: string }

/**
 * Transactional email through Resend's REST API. The job id goes in the Idempotency-Key header, so a job retried after a
 * lost reply is not delivered twice (Resend keeps keys for 24 hours).
 */
export class ResendEmail implements EmailProvider {
  constructor(private cfg: ResendConfig, private fetchFn: typeof fetch = fetch) {}

  async send(msg: EmailMessage): Promise<{ id: string }> {
    const headers: Record<string, string> = { authorization: `Bearer ${this.cfg.apiKey}`, "content-type": "application/json" };
    if (msg.idempotencyKey) headers["idempotency-key"] = msg.idempotencyKey;
    const res = await this.fetchFn(API, {
      method: "POST",
      headers,
      body: JSON.stringify({ from: this.cfg.from, to: [msg.to], subject: msg.subject, text: msg.text, ...(msg.html ? { html: msg.html } : {}), ...(this.cfg.replyTo ? { reply_to: this.cfg.replyTo } : {}) }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; name?: string; message?: string };
    if (!res.ok || !body.id) throw new Error(`Resend refused the email (${res.status}${body.name ? ` ${body.name}` : ""}): ${body.message ?? "no details"}`);
    return { id: body.id };
  }
}

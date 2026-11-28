import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { AppError } from "~/lib/errors";
import { route } from "./api";
import { clientIp, limit } from "./auth/rate";
import type { Db } from "./db/client";
import * as t from "./db/schema";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DAY = 86_400;

export const leadInput = z.discriminatedUnion("type", [
  z.object({ type: z.literal("newsletter"), email: z.string().trim().max(254) }),
  z.object({ type: z.literal("contact"), name: z.string().trim().min(1, "Enter your name.").max(120), email: z.string().trim().max(254), message: z.string().trim().min(1, "Write a message.").max(5000) }),
  z.object({ type: z.literal("institutional"), name: z.string().trim().min(1, "Enter your name.").max(120), email: z.string().trim().max(254), institution: z.string().trim().min(1, "Enter your institution.").max(200), message: z.string().trim().min(1, "Write a message.").max(5000) }),
]);
export type LeadInput = z.infer<typeof leadInput>;

/**
 * Newsletter sign-ups, contact messages and institutional enquiries from the public site (FR-WEB-10, FR-WEB-11). Visitors
 * need no account, so each network and each email address has a ceiling; a repeated newsletter sign-up is not stored twice.
 */
export async function addLead(db: Db, input: LeadInput, ip: string, now = new Date()) {
  const email = input.email.toLowerCase();
  if (!EMAIL.test(email)) throw new AppError("invalid_email", "Enter a valid email address.", 422);
  await limit(db, `lead:ip:${ip}`, 10, 3600, now, "Too many messages from this network. Please try again later.");
  await limit(db, `lead:email:${email}`, 5, DAY, now, "We already have several messages from this address today. We will reply soon.");
  if (input.type === "newsletter") {
    const [existing] = await db.select({ id: t.leads.id }).from(t.leads).where(and(eq(t.leads.type, "newsletter"), sql`lower(${t.leads.email}) = ${email}`)).limit(1);
    if (existing) return;
  }
  await db.insert(t.leads).values({ type: input.type, email, name: "name" in input ? input.name : null, institution: "institution" in input ? input.institution : null, message: "message" in input ? input.message : null, createdAt: now });
}

export const leadHandlers = {
  create: route({ body: leadInput }, async (c) => { await addLead(c.db, c.body, clientIp(c.req)); return { ok: true }; }),
};

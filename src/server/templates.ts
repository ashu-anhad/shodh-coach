import { eq } from "drizzle-orm";

import { fillTemplate, isTemplateKey, TEMPLATE_SPECS, type TemplateKey } from "~/lib/templates";
import type { Channel } from "~/lib/types";
import { siteSettings } from "./commerce/state";
import type { Db } from "./db/client";
import * as t from "./db/schema";

/**
 * The text of one message, from the template an admin saved (or the default in `src/lib/templates.ts`), with its variables
 * filled in. Null when the template is switched off or does not use this channel: then nothing is sent (decision B6).
 * `evenIfOff` renders it anyway, for the delivery log.
 */
export async function renderTemplate(db: Db, key: string, vars: Record<string, string | undefined>, channel: Channel = "email", opts: { evenIfOff?: boolean } = {}): Promise<{ subject: string; text: string } | null> {
  if (!isTemplateKey(key)) return null;
  const [row] = await db.select().from(t.notificationTemplates).where(eq(t.notificationTemplates.key, key)).limit(1);
  const spec = TEMPLATE_SPECS[key as TemplateKey];
  const tpl = row ?? { ...spec, enabled: true };
  if (!opts.evenIfOff && (!tpl.enabled || !(tpl.channels as string[]).includes(channel))) return null;
  const site = (await siteSettings(db)).branding.name;
  // Empty values stay empty (an order with no invoice has no invoice line); only the greeting name has a fallback.
  const filled = { ...Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, v ?? ""])), site, name: vars.name || "there" };
  return { subject: fillTemplate(tpl.subject, filled).replace(/\s+/g, " ").trim().slice(0, 300), text: fillTemplate(tpl.body, filled) };
}

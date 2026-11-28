import { mutate } from "../store";
import type { Lead } from "../types";
import { AppError, delay, nowIso, uid } from "./base";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function addLead(lead: Omit<Lead, "id" | "createdAt">) {
  await delay();
  if (!EMAIL.test(lead.email)) throw new AppError("invalid_email", "Enter a valid email address.", 422);
  mutate((d) => {
    d.leads.unshift({ ...lead, id: uid("l"), createdAt: nowIso() });
  });
}

export const subscribeNewsletter = (email: string) => addLead({ type: "newsletter", email });
export const submitContact = (input: { name: string; email: string; message: string }) => addLead({ type: "contact", ...input });
export const submitInstitutionalEnquiry = (input: { name: string; email: string; institution: string; message: string }) =>
  addLead({ type: "institutional", ...input });
export const registerForWebinar = (input: { name: string; email: string }) => addLead({ type: "webinar", ...input });

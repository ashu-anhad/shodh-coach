// Public site settings. Values that differ per environment come from NEXT_PUBLIC_* variables.
export const site = {
  name: "ShodhCoach",
  tagline: "Learning and support for PhD scholars in India.",
  description: "Courses, live sessions and mentoring that guide research scholars from topic selection to the viva, ethically.",
  // Fallback only: the button uses the number saved in Admin, Settings, Branding when there is one.
  whatsappNumber: process.env.NEXT_PUBLIC_WHATSAPP_NUMBER ?? "918896522295",
  whatsappText: "Hi ShodhCoach, I have a question about your courses.",
  supportEmail: "support@shodhcoach.com",
  // Placeholder seller details for invoices. Replace with the registered entity once the CA confirms them.
  seller: { legalName: "ShodhCoach (placeholder legal name)", gstin: "27AAAAA0000A1Z5", address: "Pune, Maharashtra, India", stateCode: "27", sac: "999293" },
  grievanceOfficer: { name: "Grievance Officer", email: "grievance@shodhcoach.com" },
};

/** wa.me wants the number in international form with digits only; a 10-digit Indian number gets 91 in front. */
export function whatsappDigits(number: string | undefined): string {
  const digits = (number ?? "").replace(/\D/g, "").replace(/^0+/, "");
  return digits.length === 10 ? `91${digits}` : digits;
}

export function whatsappLink(number: string | undefined = site.whatsappNumber): string | null {
  const digits = whatsappDigits(number);
  if (digits.length < 11) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(site.whatsappText)}`;
}

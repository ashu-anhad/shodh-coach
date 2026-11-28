// Public site settings. Values that differ per environment come from NEXT_PUBLIC_* variables.
export const site = {
  name: "One Academy",
  tagline: "Learning and support for PhD scholars in India.",
  description: "Courses, live sessions and mentoring that guide research scholars from topic selection to the viva, ethically.",
  whatsappNumber: process.env.NEXT_PUBLIC_WHATSAPP_NUMBER ?? "919800000000",
  whatsappText: "Hi One Academy, I have a question about your courses.",
  supportEmail: "support@oneacademy.in",
  // Placeholder seller details for invoices. Replace with the registered entity once the CA confirms them.
  seller: { legalName: "One Academy (placeholder legal name)", gstin: "27AAAAA0000A1Z5", address: "Pune, Maharashtra, India", stateCode: "27", sac: "999293" },
  grievanceOfficer: { name: "Grievance Officer", email: "grievance@oneacademy.in" },
};

export function whatsappLink(): string | null {
  if (!site.whatsappNumber) return null;
  return `https://wa.me/${site.whatsappNumber}?text=${encodeURIComponent(site.whatsappText)}`;
}

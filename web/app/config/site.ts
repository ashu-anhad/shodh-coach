// Public site settings. Values that differ per environment come from `VITE_*` variables
// (see web/.env.example); the defaults are placeholders until the founder confirms them.
const env = import.meta.env;

export const site = {
  name: "One Academy",
  url: (env.VITE_SITE_URL as string | undefined) ?? "https://oneacademy.in",
  description: "Learning and support for PhD scholars in India.",
  defaultImage: "/og-default.png",
  whatsappNumber: (env.VITE_WHATSAPP_NUMBER as string | undefined) ?? "",
  whatsappText: "Hi One Academy, I have a question about your courses.",
  grievanceOfficer: {
    name: (env.VITE_GRIEVANCE_OFFICER_NAME as string | undefined) ?? "Grievance Officer",
    email: (env.VITE_GRIEVANCE_OFFICER_EMAIL as string | undefined) ?? "grievance@oneacademy.in",
  },
  supportEmail: (env.VITE_SUPPORT_EMAIL as string | undefined) ?? "support@oneacademy.in",
};

export function whatsappLink(): string | null {
  if (!site.whatsappNumber) return null;
  return `https://wa.me/${site.whatsappNumber}?text=${encodeURIComponent(site.whatsappText)}`;
}

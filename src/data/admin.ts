import { defaultTemplates } from "~/lib/templates";
import type { NotificationTemplate, SiteContent, SiteSettings } from "~/lib/types";
import { FAQ } from "./faq";
import { LEGAL } from "./legal";

export const DEFAULT_SETTINGS: SiteSettings = {
  branding: { name: "ShodhCoach", tagline: "Learning and support for PhD scholars in India.", supportEmail: "support@shodhcoach.com", whatsapp: "919800000000" },
  tax: { legalName: "ShodhCoach (placeholder legal name)", gstin: "27AAAAA0000A1Z5", stateCode: "27", sac: "999293", address: "Pune, Maharashtra, India", defaultRateBp: 1800 },
  refund: { windowDays: 7, maxConsumedPct: 20, sessionHours: 24, membershipHours: 48 },
  integrations: {
    razorpay: { enabled: true, mode: "test", keyId: "rzp_test_xxxxxxxxxxxx" },
    mux: { enabled: true, tokenId: "mux_xxxxxxxx" },
    email: { enabled: true, provider: "Amazon SES" },
    google: { enabled: true, clientId: "000000000000-xxxx.apps.googleusercontent.com" },
  },
  maintenance: { on: false, message: "We are making improvements and will be back shortly." },
  certificate: { signatory: "Dr. Ananya Rao", signatoryTitle: "Domain lead, ShodhCoach", minCompletionPct: 100 },
};

export const DEFAULT_SITE_CONTENT: SiteContent = {
  hero: { title: "Know exactly what to do next in your PhD", subtitle: "Learn from experts, get help when you are stuck, and move through every stage from topic selection to the viva. We teach you to do your own research and never do it for you." },
  banner: { enabled: false, text: "Early-bird offer: 20% off selected courses with code EARLYBIRD20.", href: "/courses" },
  homeSections: [
    { id: "stages", label: "PhD journey, stage by stage", enabled: true }, { id: "featured", label: "Featured courses", enabled: true }, { id: "bundles", label: "Bundles", enabled: true },
    { id: "live", label: "Upcoming live sessions", enabled: true }, { id: "why", label: "Why ShodhCoach", enabled: true }, { id: "teachers", label: "Instructors", enabled: true }, { id: "testimonials", label: "Testimonials", enabled: true },
  ],
  menu: [{ href: "/roadmap", label: "Roadmap" }, { href: "/courses", label: "Courses" }, { href: "/live", label: "Live" }, { href: "/mentors", label: "Mentors" }, { href: "/pricing", label: "Pricing" }],
  pages: LEGAL.map((l) => ({ slug: l.slug, title: l.title, updated: l.updated, published: true, sections: l.sections })),
  faqs: FAQ.flatMap((g, gi) => g.items.map((it, i) => ({ id: `faq-${gi}-${i}`, group: g.group, q: it.q, a: it.a }))),
  seo: { title: "ShodhCoach: courses and support for PhD scholars", description: "Courses, live sessions and mentoring that guide research scholars from topic selection to the viva, ethically." },
};

/** The message templates, from the registry the server also sends with (`src/lib/templates.ts`). */
export const TEMPLATES: NotificationTemplate[] = defaultTemplates();

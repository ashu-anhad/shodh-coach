import { z } from "zod";

/** Request bodies for the auth and account routes. The browser forms can reuse these. */
const channels = z.object({ email: z.boolean(), whatsapp: z.boolean(), sms: z.boolean(), in_app: z.boolean() });

export const scholarProfile = z.object({
  discipline: z.string().max(100), status: z.string().max(50), stageId: z.number().int().min(0).max(7), mode: z.enum(["full_time", "part_time"]), institution: z.string().max(200),
  topic: z.string().max(300).optional(), methodology: z.enum(["quantitative", "qualitative", "mixed", "undecided"]), tools: z.array(z.string().max(60)).max(30), challenges: z.array(z.string().max(100)).max(30),
  goals: z.array(z.string().max(100)).max(30), bio: z.string().max(1000).optional(), links: z.record(z.string(), z.string().max(300)).optional(),
});

export const schemas = {
  signup: z.object({ fullName: z.string().max(120), email: z.string().max(254), password: z.string().max(200), acceptTerms: z.boolean(), acceptPrivacy: z.boolean(), acceptIntegrity: z.boolean(), marketingOptIn: z.boolean().default(false) }),
  login: z.object({ email: z.string().max(254), password: z.string().max(200) }),
  token: z.object({ token: z.string().min(10).max(200) }),
  email: z.object({ email: z.string().max(254) }),
  reset: z.object({ token: z.string().min(10).max(200), password: z.string().max(200) }),
  otpRequest: z.object({ mobile: z.string().max(20) }),
  otpVerify: z.object({ mobile: z.string().max(20), code: z.string().max(10) }),
  policies: z.object({ terms: z.boolean(), privacy: z.boolean(), integrity: z.boolean(), marketing: z.boolean().default(false) }),
  onboarding: z.object({ mobile: z.string().max(20).optional(), profile: scholarProfile }),
  profile: z.object({ fullName: z.string().max(120), mobile: z.string().max(20).optional(), timeZone: z.string().max(60).optional(), profile: scholarProfile }),
  password: z.object({ current: z.string().max(200), next: z.string().max(200) }),
  prefs: z.object({ account: channels, orders: channels, learning: channels, live: channels, mentoring: channels, support: channels, marketing: channels }),
  googleDev: z.object({ email: z.string().max(254), name: z.string().max(120) }),
};

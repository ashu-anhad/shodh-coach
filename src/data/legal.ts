export interface LegalPage {
  slug: string;
  title: string;
  updated: string;
  sections: { heading: string; body: string }[];
}

/** DRAFT text for the prototype. Every page is marked pending legal review until counsel signs it off. */
export const LEGAL: LegalPage[] = [
  {
    slug: "terms",
    title: "Terms of use",
    updated: "2026-11-28",
    sections: [
      { heading: "Using ShodhCoach", body: "You may use ShodhCoach for your own learning. You must give accurate details, keep your password private and not share your account." },
      { heading: "Content and licence", body: "Courses, videos and resources belong to ShodhCoach or its instructors. Your purchase gives you a personal, non-transferable licence to view them. You may not copy, resell or publish them." },
      { heading: "Conduct", body: "Be respectful in live sessions, doubts and reviews. We may remove content or suspend accounts that break these rules." },
      { heading: "Liability", body: "Courses are educational. We do not guarantee admission, publication or any examination result." },
    ],
  },
  {
    slug: "privacy",
    title: "Privacy policy",
    updated: "2026-12-12",
    sections: [
      { heading: "What we collect", body: "Your name, email, phone number, academic profile, learning activity, orders and support messages." },
      { heading: "How we use it", body: "To run your account, deliver courses and sessions, process payments, send service messages and, if you agree, marketing. We do not sell personal data." },
      { heading: "Who we share it with", body: "Service providers who help us operate: payments, email and analytics. They may only use data to provide their service to us." },
      { heading: "Videos", body: "Course videos and live sessions play in YouTube's player in privacy-enhanced mode. When you press Play, YouTube (Google) receives the information its player needs, such as your IP address and device details, under Google's privacy policy. We do not share your name or email with YouTube." },
      { heading: "Your rights", body: "You can download, correct or delete your data from your account, or write to our grievance officer using the details in the site footer." },
    ],
  },
  {
    slug: "refund",
    title: "Refund policy",
    updated: "2026-11-28",
    sections: [
      { heading: "Courses and bundles", body: "Ask for a refund within 7 days of purchase if you have completed less than 20% of the content. Approved refunds go back to the original payment method." },
      { heading: "Live sessions and mentoring", body: "Cancel a ticket or booking at least 24 hours before the start for a full refund. Later cancellations are not refunded unless we cancel or reschedule." },
      { heading: "Memberships", body: "Cancel any time. The plan stays active until the end of the paid period. Fees already paid are not refunded, except for a first charge cancelled within 48 hours." },
    ],
  },
  {
    slug: "academic-integrity",
    title: "Academic integrity",
    updated: "2026-11-28",
    sections: [
      { heading: "Our promise", body: "We help you become a better researcher. We never write, rewrite or ghost-write your thesis, papers or assignments." },
      { heading: "What mentors can do", body: "Explain methods, review your drafts and give feedback, point to sources and help you plan. Final writing and analysis stay yours." },
      { heading: "Breaches", body: "Requests for ghost-writing are declined and may lead to account suspension." },
    ],
  },
  {
    slug: "cookies",
    title: "Cookie policy",
    updated: "2026-11-28",
    sections: [
      { heading: "Essential", body: "Needed to keep you logged in and remember your cart. These are always on." },
      { heading: "Analytics and marketing", body: "Optional. We only set them if you accept them in the cookie banner. You can change your choice at any time from the footer." },
    ],
  },
];

import type { InstructorProfile, Mentor, NotifPrefs, ResourceItem, Role, ScholarProfile, User } from "~/lib/types";

export const DEMO_PASSWORD = "Demo@12345";

export function defaultNotifPrefs(): NotifPrefs {
  const on = { email: true, whatsapp: false, sms: false, in_app: true };
  return {
    account: { ...on }, orders: { ...on }, learning: { ...on }, live: { ...on, whatsapp: true },
    mentoring: { ...on }, support: { ...on }, marketing: { email: false, whatsapp: false, sms: false, in_app: false },
  };
}

function user(
  id: string, fullName: string, email: string, roles: Role[], extra: Partial<User> = {},
): User {
  return {
    id, fullName, email, roles, password: DEMO_PASSWORD, status: "active", emailVerified: true,
    onboarded: true, policiesAccepted: true, marketingOptIn: false, createdAt: "2026-09-01T09:00:00.000Z",
    notifPrefs: defaultNotifPrefs(), ...extra,
  };
}

const priyaProfile: ScholarProfile = {
  discipline: "Management", status: "year_1", stageId: 2, mode: "full_time",
  institution: "Savitribai Phule Pune University", methodology: "quantitative",
  topic: "Employee engagement in hybrid work", tools: ["Excel", "Zotero"],
  challenges: ["Finding literature", "Statistics"], goals: ["Complete coursework", "Publish a paper"],
};
const rajeshProfile: ScholarProfile = {
  discipline: "Commerce", status: "year_3", stageId: 5, mode: "part_time",
  institution: "Delhi University", methodology: "quantitative", tools: ["SPSS", "Excel"],
  challenges: ["Statistics", "Publishing"], goals: ["Publish a paper", "Build analysis skills"],
};

// Demo accounts: every one uses DEMO_PASSWORD. Shown on the login page and in the demo panel of the prototype.
export const DEMO_GROUPS = ["Learners", "Teaching", "Staff"] as const;
export const DEMO_ACCOUNTS: { id: string; label: string; group: (typeof DEMO_GROUPS)[number] }[] = [
  { id: "u-priya", label: "Learner (Priya, Year 1 PhD)", group: "Learners" },
  { id: "u-rajesh", label: "Learner (Rajesh, part-time, Pro member)", group: "Learners" },
  { id: "u-premium", label: "Learner (Divya, Premium member)", group: "Learners" },
  { id: "u-arjun", label: "Learner (Arjun, new and unverified)", group: "Learners" },
  { id: "u-blocked", label: "Blocked account (shows the error)", group: "Learners" },
  { id: "u-ananya", label: "Instructor and mentor (Dr. Ananya Rao, lead)", group: "Teaching" },
  { id: "u-vikram", label: "Instructor (Vikram, statistics and SPSS)", group: "Teaching" },
  { id: "u-kavita", label: "Mentor only (Dr. Kavita Nair)", group: "Teaching" },
  { id: "u-ta", label: "Teaching assistant (Rahul)", group: "Teaching" },
  { id: "u-content", label: "Content manager", group: "Staff" },
  { id: "u-support", label: "Support agent", group: "Staff" },
  { id: "u-finance", label: "Finance manager", group: "Staff" },
  { id: "u-admin", label: "Super admin", group: "Staff" },
];

const FIRST = ["Aarav", "Diya", "Kabir", "Ishita", "Rohan", "Neha", "Siddharth", "Pooja", "Aditya", "Sneha", "Manish", "Ritu",
  "Harsh", "Anjali", "Varun", "Kavya", "Nikhil", "Shruti", "Gaurav", "Meera", "Tanmay", "Bhavna", "Yash", "Lakshmi"];
const LAST = ["Sharma", "Verma", "Nair", "Reddy", "Gupta", "Iyer", "Patel", "Das", "Mehta", "Joshi", "Singh", "Menon",
  "Kulkarni", "Banerjee", "Chauhan", "Pillai", "Khan", "Desai", "Bose", "Rao", "Shah", "Kapoor", "Mishra", "Thakur"];

function syntheticLearners(): User[] {
  return FIRST.map((first, i) => {
    const last = LAST[(i * 7) % LAST.length];
    const day = 1 + ((i * 5) % 27);
    return user(`u-s${String(i + 1).padStart(2, "0")}`, `${first} ${last}`,
      `${first}.${last}@example.in`.toLowerCase(), ["learner"], {
        createdAt: `2026-${i % 2 ? "10" : "09"}-${String(day).padStart(2, "0")}T10:00:00.000Z`,
        onboarded: i % 5 !== 0, emailVerified: i % 7 !== 0,
        profile: i % 5 === 0 ? undefined : {
          discipline: ["Management", "Commerce", "Education", "Economics"][i % 4], status: ["year_1", "year_2", "year_3"][i % 3],
          stageId: 1 + (i % 6), mode: i % 3 === 0 ? "part_time" : "full_time",
          institution: ["Pune University", "Delhi University", "Anna University", "Mumbai University"][i % 4],
          methodology: ["quantitative", "qualitative", "mixed", "undecided"][i % 4] as ScholarProfile["methodology"],
          tools: [], challenges: [], goals: [],
        },
      });
  });
}

export const USERS: User[] = [
  user("u-priya", "Priya Menon", "priya@demo.shodhcoach.in", ["learner"], {
    mobile: "9820012345", profile: priyaProfile, marketingOptIn: true, createdAt: "2026-10-04T08:30:00.000Z",
  }),
  user("u-rajesh", "Rajesh Kumar", "rajesh@demo.shodhcoach.in", ["learner"], {
    mobile: "9811098765", profile: rajeshProfile, createdAt: "2026-09-18T12:10:00.000Z",
  }),
  user("u-premium", "Divya Prasad", "divya@demo.shodhcoach.in", ["learner"], {
    mobile: "9830011122", profile: { ...priyaProfile, status: "year_2", stageId: 3, institution: "Christ University, Bengaluru", topic: "Consumer trust in digital lending" },
    createdAt: "2026-10-12T09:00:00.000Z",
  }),
  user("u-blocked", "Blocked Account", "blocked@demo.shodhcoach.in", ["learner"], { status: "blocked", createdAt: "2026-09-01T09:00:00.000Z" }),
  user("u-arjun", "Arjun Nambiar", "arjun@demo.shodhcoach.in", ["learner"], {
    onboarded: false, emailVerified: false, createdAt: "2026-11-24T16:45:00.000Z",
  }),
  user("u-ananya", "Dr. Ananya Rao", "ananya@demo.shodhcoach.in", ["instructor", "mentor"], { createdAt: "2026-08-15T09:00:00.000Z" }),
  user("u-meena", "Dr. Meena Iyer", "meena@demo.shodhcoach.in", ["instructor", "mentor"], { createdAt: "2026-08-20T09:00:00.000Z" }),
  user("u-vikram", "Prof. Vikram Sethi", "vikram@demo.shodhcoach.in", ["instructor", "mentor"], { createdAt: "2026-08-22T09:00:00.000Z" }),
  user("u-kavita", "Dr. Kavita Nair", "kavita@demo.shodhcoach.in", ["mentor"], { createdAt: "2026-09-02T09:00:00.000Z" }),
  user("u-sana", "Sana Qureshi", "sana@demo.shodhcoach.in", ["ta"], { createdAt: "2026-09-05T09:00:00.000Z" }),
  user("u-content", "Content Manager", "content@demo.shodhcoach.in", ["content_manager"]),
  user("u-ta", "Rahul Menon", "rahul.ta@demo.shodhcoach.in", ["ta"], { createdAt: "2026-09-10T09:00:00.000Z" }),
  user("u-support", "Support Agent", "support@demo.shodhcoach.in", ["support"]),
  user("u-finance", "Finance Manager", "finance@demo.shodhcoach.in", ["finance"]),
  user("u-admin", "Super Admin", "admin@demo.shodhcoach.in", ["super_admin"]),
  ...syntheticLearners(),
];

export const INSTRUCTORS: InstructorProfile[] = [
  { userId: "u-ananya", isLead: true, headline: "Domain lead, research methodology and publishing",
    bio: "Ananya holds a PhD in Management and has supervised over 40 scholars. She teaches the research journey end to end: topic, literature, design, writing and the viva.",
    credentials: ["PhD, Management", "20 years in research and teaching", "Reviewer for three Scopus-indexed journals"] },
  { userId: "u-meena", headline: "Qualitative research and literature review",
    bio: "Meena is a professor of sociology who teaches thematic analysis, NVivo and systematic literature searching.",
    credentials: ["PhD, Sociology", "NVivo certified trainer", "Author of two methodology textbooks"] },
  { userId: "u-vikram", headline: "Statistics, SPSS and structural equation modelling",
    bio: "Vikram teaches data analysis for management and commerce scholars, from SPSS basics to AMOS and SmartPLS.",
    credentials: ["PhD, Statistics", "Corporate analytics consultant", "Taught SEM to 3,000+ scholars"] },
];

export const MENTORS: Mentor[] = [
  { userId: "u-ananya", headline: "Topic selection, synopsis and viva coaching",
    bio: "One-on-one sessions to sharpen your research question, structure your synopsis and rehearse the viva.",
    expertise: ["Topic selection", "Synopsis", "Viva preparation"], tools: ["Zotero"], languages: ["English", "Hindi"],
    price30Paise: 99900, price60Paise: 179900, rating: 4.9, ratingCount: 112,
    weekly: [{ weekday: 2, start: "18:00", end: "21:00" }, { weekday: 4, start: "18:00", end: "21:00" }, { weekday: 6, start: "10:00", end: "13:00" }],
    bufferMin: 15, maxPerDay: 4 },
  { userId: "u-meena", headline: "Qualitative methods and thematic analysis",
    bio: "Help with interview design, coding frameworks and writing up qualitative findings.",
    expertise: ["Qualitative design", "Thematic analysis", "Literature review"], tools: ["NVivo", "ATLAS.ti"], languages: ["English", "Tamil"],
    price30Paise: 119900, price60Paise: 209900, rating: 4.8, ratingCount: 76,
    weekly: [{ weekday: 1, start: "17:00", end: "20:00" }, { weekday: 3, start: "17:00", end: "20:00" }],
    bufferMin: 15, maxPerDay: 3 },
  { userId: "u-vikram", headline: "Statistics, SEM and data analysis clinics",
    bio: "Bring your dataset and questions: test selection, SEM models, reliability and validity.",
    expertise: ["SEM", "Statistical tests", "Questionnaire validation"], tools: ["SPSS", "AMOS", "SmartPLS", "R"], languages: ["English", "Hindi"],
    price30Paise: 129900, price60Paise: 229900, rating: 4.9, ratingCount: 94,
    weekly: [{ weekday: 2, start: "19:00", end: "22:00" }, { weekday: 5, start: "19:00", end: "22:00" }, { weekday: 0, start: "11:00", end: "14:00" }],
    bufferMin: 15, maxPerDay: 3 },
  { userId: "u-kavita", headline: "Choosing journals and responding to reviewers",
    bio: "Practical help with journal selection, avoiding predatory journals and replying to reviewer comments.",
    expertise: ["Journal selection", "Publishing", "Reviewer responses"], tools: ["Zotero", "Mendeley"], languages: ["English", "Malayalam"],
    price30Paise: 99900, price60Paise: 169900, rating: 4.7, ratingCount: 41,
    weekly: [{ weekday: 3, start: "19:00", end: "21:00" }, { weekday: 6, start: "14:00", end: "17:00" }],
    bufferMin: 10, maxPerDay: 3 },
];

export const RESOURCES: ResourceItem[] = [
  { id: "r01", title: "Research proposal template", description: "A section-by-section template with prompts for entrance and interview proposals.", kind: "template", stageId: 0, discipline: "Any", access: "free", sizeKb: 220, format: "DOCX", downloads: 1840 },
  { id: "r02", title: "PhD interview question bank", description: "60 common interview questions with what examiners look for.", kind: "guide", stageId: 0, discipline: "Any", access: "registered", sizeKb: 410, format: "PDF", downloads: 960 },
  { id: "r03", title: "Supervisor meeting agenda", description: "A one-page agenda and action-log template for supervisor meetings.", kind: "template", stageId: 1, discipline: "Any", access: "free", sizeKb: 90, format: "DOCX", downloads: 2210 },
  { id: "r04", title: "Topic selection checklist", description: "Ten questions that test whether a topic is researchable.", kind: "checklist", stageId: 1, discipline: "Any", access: "free", sizeKb: 70, format: "PDF", downloads: 1730 },
  { id: "r05", title: "Literature review matrix", description: "Spreadsheet template to summarise papers, methods and gaps.", kind: "template", stageId: 2, discipline: "Any", access: "registered", sizeKb: 130, format: "XLSX", downloads: 2890 },
  { id: "r06", title: "Search string builder guide", description: "How to turn a research question into Scopus and Web of Science search strings.", kind: "guide", stageId: 2, discipline: "Any", access: "registered", sizeKb: 350, format: "PDF", downloads: 1120 },
  { id: "r07", title: "Questionnaire design checklist", description: "Check items for double-barrelled, leading and unclear questions.", kind: "checklist", stageId: 3, discipline: "Management", access: "free", sizeKb: 85, format: "PDF", downloads: 1450 },
  { id: "r08", title: "Informed consent form template", description: "Editable consent form for surveys and interviews.", kind: "template", stageId: 3, discipline: "Any", access: "registered", sizeKb: 60, format: "DOCX", downloads: 880 },
  { id: "r09", title: "Synopsis structure template", description: "Chapter-wise synopsis outline accepted by most universities.", kind: "template", stageId: 4, discipline: "Any", access: "registered", sizeKb: 180, format: "DOCX", downloads: 2050 },
  { id: "r10", title: "Sample survey dataset (n=320)", description: "Anonymised employee survey dataset for practising SPSS.", kind: "dataset", stageId: 5, discipline: "Management", access: "course", courseId: "c12", sizeKb: 520, format: "SAV", downloads: 640 },
  { id: "r11", title: "SPSS syntax: reliability and EFA", description: "Ready-to-run syntax files for Cronbach's alpha and factor analysis.", kind: "syntax", stageId: 5, discipline: "Management", access: "course", courseId: "c12", sizeKb: 14, format: "SPS", downloads: 590 },
  { id: "r12", title: "SEM model reporting checklist", description: "Fit indices and the values reviewers expect, with interpretation.", kind: "checklist", stageId: 5, discipline: "Management", access: "member", sizeKb: 95, format: "PDF", downloads: 770 },
  { id: "r13", title: "Interview coding framework", description: "Starter codebook for thematic analysis in NVivo.", kind: "template", stageId: 5, discipline: "Sociology", access: "course", courseId: "c15", sizeKb: 110, format: "XLSX", downloads: 410 },
  { id: "r14", title: "Predatory journal red-flag checklist", description: "Twelve signs a journal may be predatory, with official lists to check.", kind: "checklist", stageId: 6, discipline: "Any", access: "free", sizeKb: 75, format: "PDF", downloads: 3320 },
  { id: "r15", title: "Cover letter and reviewer response templates", description: "Templates for submission letters and point-by-point replies.", kind: "template", stageId: 6, discipline: "Any", access: "registered", sizeKb: 120, format: "DOCX", downloads: 1380 },
  { id: "r16", title: "Thesis chapter structure", description: "Recommended chapter outline with page-length guidance.", kind: "template", stageId: 7, discipline: "Any", access: "registered", sizeKb: 160, format: "DOCX", downloads: 1760 },
  { id: "r17", title: "Viva preparation question list", description: "Likely examiner questions by chapter.", kind: "guide", stageId: 7, discipline: "Any", access: "member", sizeKb: 300, format: "PDF", downloads: 920 },
  { id: "r18", title: "Citation style quick guide (APA 7)", description: "One-page summary of APA 7 in-text and reference rules.", kind: "guide", stageId: 6, discipline: "Any", access: "free", sizeKb: 65, format: "PDF", downloads: 2640 },
];

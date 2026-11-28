import type { Bundle, Course, CourseLevel, CourseType, Lesson, LessonType, Section } from "~/lib/types";

/*
 * Launch curriculum from the BRD (section 19), plus a free starter course.
 * Curricula use a compact notation: "Section title: lesson / lesson [Q] / lesson [A]".
 * Suffix codes: [Q] quiz, [A] assignment, [T] text, [F] downloadable file, [L] live class, [P] PDF.
 */
interface Def {
  no: number; slug: string; title: string; subtitle: string; blurb: string;
  stage: number; cat: string; level: CourseLevel; type?: CourseType; price: number; compareAt?: number; sale?: boolean;
  tools?: string[]; by: string[]; outcomes: string[]; curriculum: string[]; badges?: Course["badges"];
  status?: Course["status"]; cohort?: { startsAt: string; endsAt: string; seats: number; seatsLeft: number };
}

const CODES: Record<string, LessonType> = { Q: "quiz", A: "assignment", T: "text", F: "file", L: "live", P: "pdf" };
const MINUTES: Record<LessonType, number> = { video: 0, text: 4, pdf: 6, file: 3, quiz: 10, assignment: 30, live: 60, link: 5 };

function hash(s: string): number {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

function parseLesson(courseId: string, si: number, li: number, raw: string, isFirst: boolean): Lesson {
  const m = raw.match(/^(.*?)\s*\[([QATFLP])\]$/);
  const title = (m ? m[1] : raw).trim();
  const type: LessonType = m ? CODES[m[2]] : "video";
  const id = `${courseId}-s${si + 1}-l${li + 1}`;
  const lesson: Lesson = {
    id, title, type, isPreview: isFirst,
    durationMin: type === "video" ? 6 + (hash(title) % 9) : MINUTES[type],
  };
  if (type === "quiz") lesson.quizId = `qz-${id}`;
  if (type === "assignment") lesson.assignmentId = `as-${id}`;
  if (type === "text") lesson.body = `${title}. This reading summarises the key ideas from the previous lessons and gives you prompts to apply them to your own research.`;
  return lesson;
}

function buildSections(courseId: string, curriculum: string[]): Section[] {
  return curriculum.map((line, si) => {
    const [title, rest] = line.split(": ");
    return {
      id: `${courseId}-s${si + 1}`,
      title,
      lessons: rest.split(" / ").map((raw, li) => parseLesson(courseId, si, li, raw, si === 0 && li === 0)),
    };
  });
}

const SALE_END = "2026-12-15T18:29:00.000Z";

const DEFS: Def[] = [
  { no: 0, slug: "phd-roadmap-in-60-minutes", title: "PhD Roadmap in 60 Minutes", subtitle: "A free starter course for every scholar", price: 0,
    blurb: "A one-hour tour of the eight stages of the PhD journey, so you always know what to do next.",
    stage: 0, cat: "cat-start", level: "beginner", by: ["u-ananya"], badges: ["new"],
    outcomes: ["See the whole PhD journey on one page", "Know what each stage expects of you", "Pick the right course for your stage", "Leave with a first-year checklist"],
    curriculum: ["Understand the journey: What a PhD really involves / The eight stages of the roadmap / Where scholars get stuck",
      "Plan your first year: Setting goals and milestones / Working with your supervisor [T] / First-year checklist [F]",
      "Next steps: Choosing your learning path [Q] / Start your roadmap [A]"] },
  { no: 1, slug: "starting-your-phd-right", title: "Starting Your PhD Right: Mindset, Planning & Supervisor Relationship", subtitle: "Build the habits and relationships that carry you to submission", price: 1499,
    blurb: "Most scholars lose months in year one. This course gives you a timeline, a supervisor routine and sustainable habits.",
    stage: 1, cat: "cat-start", level: "beginner", by: ["u-ananya"],
    outcomes: ["Create a realistic PhD timeline", "Run productive supervisor meetings", "Build sustainable reading and writing habits", "Avoid the common first-year mistakes"],
    curriculum: ["Mindset and planning: Why scholars drop out / Building a realistic PhD timeline / Time and energy management [Q]",
      "Working with your supervisor: Setting expectations in week one / Running effective supervisor meetings / Handling disagreement and delays [T]",
      "Habits that last: Reading and note-making routine / Writing a little every day / Your first-year plan [A]"] },
  { no: 2, slug: "finding-a-researchable-topic", title: "Finding a Researchable Topic & Writing Research Questions", subtitle: "Move from a vague interest to a defensible research question", price: 1999, compareAt: 2499, sale: true,
    blurb: "Learn a repeatable method to test whether a topic is researchable and to write questions your supervisor will approve.",
    stage: 1, cat: "cat-start", level: "beginner", by: ["u-ananya"],
    outcomes: ["Test whether a topic is researchable", "Write sharp research questions", "Align questions, objectives and hypotheses", "Present your topic with confidence"],
    curriculum: ["From interest to topic: Where topics come from / Scanning the field in two days / Testing whether a topic is researchable [Q]",
      "Research questions: Anatomy of a good research question / Narrowing and sharpening / Aligning questions, objectives and hypotheses [T]",
      "Defending your topic: Presenting your topic to your supervisor / Common pitfalls and fixes / Write your research questions [A]"] },
  { no: 3, slug: "reference-management-zotero-mendeley", title: "Reference Management with Zotero / Mendeley", subtitle: "Stop losing papers and fighting with citations", price: 999,
    blurb: "Set up a reference library once and cite in any style for the rest of your PhD.",
    stage: 1, cat: "cat-start", level: "beginner", tools: ["Zotero", "Mendeley"], by: ["u-meena"],
    outcomes: ["Choose and set up a reference manager", "Insert citations in Word in any style", "Keep a clean, backed-up library", "Share a library with your supervisor"],
    curriculum: ["Set-up: Choosing between Zotero and Mendeley / Installing and importing your library / Folders, tags and notes",
      "Working with citations: Inserting citations in Word [F] / Switching citation styles / Collaborating with a supervisor [Q]",
      "Keeping a clean library: Removing duplicates and fixing metadata / Backing up your library / Build your starter library [A]"] },
  { no: 4, slug: "literature-search-strategies", title: "Literature Search Strategies (Scopus, Web of Science, Google Scholar)", subtitle: "Find the papers that matter, and document how you found them", price: 1799,
    blurb: "Turn a research question into search strings that return relevant, high-quality papers.",
    stage: 2, cat: "cat-lit", level: "beginner", tools: ["Scopus", "Web of Science", "Google Scholar"], by: ["u-meena"],
    outcomes: ["Build effective Boolean search strings", "Search Scopus, Web of Science and Google Scholar", "Use citation chaining and alerts", "Document your search for the thesis"],
    curriculum: ["How databases work: Scopus, Web of Science and Google Scholar compared / Keywords, synonyms and controlled terms / Boolean operators that work",
      "Building search strings: From question to search string / Filters, truncation and wildcards [Q] / Search string worksheet [F]",
      "Search in practice: Running a search in Scopus / Citation chaining and alerts / Run and document your search [A]"] },
  { no: 5, slug: "writing-a-literature-review", title: "Writing a Literature Review & Identifying Research Gaps", subtitle: "Synthesise the field and justify your study", price: 2299, compareAt: 2799, sale: true, badges: ["bestseller"],
    blurb: "Go from a pile of papers to a critical, well-structured review that ends in a convincing research gap.",
    stage: 2, cat: "cat-lit", level: "beginner", by: ["u-ananya", "u-meena"],
    outcomes: ["Read papers quickly and critically", "Organise a literature matrix", "Write synthesis, not summary", "State a defensible research gap"],
    curriculum: ["Reading for review: Reading papers quickly and critically / Building a literature matrix [F] / Spotting themes and debates",
      "Structuring the review: Thematic vs chronological structure / Synthesising instead of summarising / Writing a strong critical paragraph [Q]",
      "Finding the gap: Types of research gap / Writing the gap statement / Draft your review section [A]"] },
  { no: 6, slug: "systematic-review-bibliometric-analysis", title: "Systematic Literature Review & Bibliometric Analysis (VOSviewer, Biblioshiny)", subtitle: "A rigorous, reproducible review with maps and clusters", price: 3499,
    blurb: "Follow PRISMA, screen studies properly and visualise a field with VOSviewer and Biblioshiny.",
    stage: 2, cat: "cat-lit", level: "intermediate", type: "hybrid", tools: ["VOSviewer", "Biblioshiny", "Scopus"], by: ["u-meena"],
    outcomes: ["Write a systematic review protocol", "Screen and assess studies with PRISMA", "Run a bibliometric analysis", "Report maps and clusters correctly"],
    curriculum: ["Systematic review basics: Protocols and PRISMA / Inclusion and exclusion criteria / Screening and quality assessment [Q]",
      "Bibliometric analysis: Exporting data from Scopus / Mapping with VOSviewer / Analysis with Biblioshiny",
      "Reporting: Interpreting maps and clusters / Writing the results / Complete a mini systematic review [A]"] },
  { no: 7, slug: "research-methodology", title: "Research Methodology (aligned with UGC coursework)", subtitle: "The core coursework every scholar needs, taught in a live cohort", price: 2499, type: "cohort",
    blurb: "An eight-week cohort covering paradigms, designs, variables, validity and planning your own study.",
    stage: 4, cat: "cat-design", level: "beginner", by: ["u-vikram"], badges: ["bestseller"],
    cohort: { startsAt: "2026-12-14T13:00:00.000Z", endsAt: "2027-02-08T13:00:00.000Z", seats: 60, seatsLeft: 22 },
    outcomes: ["Choose the right research design", "Define variables, hypotheses and models", "Judge reliability and validity", "Write your methodology plan"],
    curriculum: ["Foundations: Research paradigms and philosophy / Quantitative, qualitative and mixed methods / Types of research design [Q]",
      "Design choices: Variables, hypotheses and models / Reliability and validity / Live class: weekly Q&A [L] / Choosing methods for your question [T]",
      "Planning your study: Research design chapter structure / Ethics and approvals / Draft your methodology plan [A]"] },
  { no: 8, slug: "questionnaire-design-scale-development", title: "Questionnaire Design, Scale Development & Pilot Testing", subtitle: "Build a questionnaire that measures what you mean", price: 2799,
    blurb: "From constructs to items to a pilot-tested, reliable instrument.",
    stage: 3, cat: "cat-design", level: "intermediate", tools: ["SPSS"], by: ["u-vikram"],
    outcomes: ["Turn constructs into good items", "Adapt and validate existing scales", "Avoid leading and double-barrelled questions", "Run a pilot and check reliability"],
    curriculum: ["Designing items: From constructs to items / Question types and scales / Avoiding double-barrelled and leading questions [Q]",
      "Developing scales: Using and adapting existing scales / Content validity and expert review / Questionnaire layout and flow [F]",
      "Pilot testing: Running a pilot / Reliability analysis in SPSS / Revise and finalise your questionnaire [A]"] },
  { no: 9, slug: "sampling-techniques-sample-size", title: "Sampling Techniques & Sample Size Determination", subtitle: "Justify who you studied and how many", price: 1799,
    blurb: "Choose a sampling method, calculate the sample size and defend both in your thesis.",
    stage: 3, cat: "cat-design", level: "beginner", by: ["u-vikram"],
    outcomes: ["Choose a suitable sampling method", "Calculate sample size for surveys and SEM", "Avoid common sampling errors", "Write a sampling section that survives the viva"],
    curriculum: ["Sampling basics: Population, frame and sample / Probability sampling methods / Non-probability sampling methods [Q]",
      "Sample size: Sample size for surveys / Sample size for SEM / Using calculators and tools [F]",
      "Putting it together: Justifying your sampling in the thesis / Common sampling errors / Write your sampling plan [A]"] },
  { no: 10, slug: "research-publication-ethics", title: "Research & Publication Ethics (RPE)", subtitle: "UGC-prescribed coursework, explained plainly", price: 1499,
    blurb: "Covers the Research and Publication Ethics syllabus: misconduct, authorship, indexing and similarity checking.",
    stage: 4, cat: "cat-design", level: "beginner", by: ["u-ananya"],
    outcomes: ["Recognise research misconduct", "Apply authorship and conflict-of-interest rules", "Spot predatory journals", "Use similarity-checking tools"],
    curriculum: ["Ethics foundations: Philosophy and ethics in research / Scientific misconduct / Ethical review and consent [Q]",
      "Publication ethics: Authorship and contributorship / Conflicts of interest / Predatory journals and conferences [T]",
      "Tools and practice: Indexing and metrics (h-index, impact factor) / Similarity checking tools / Ethics case study [A]"] },
  { no: 11, slug: "writing-a-synopsis", title: "Writing a Synopsis / Research Proposal", subtitle: "Write a synopsis your committee will approve", price: 1999,
    blurb: "A section-by-section guide to the synopsis, with templates and a self-review checklist.",
    stage: 4, cat: "cat-design", level: "beginner", by: ["u-ananya"],
    outcomes: ["Structure a synopsis section by section", "Write a clear rationale and objectives", "Present your methodology plan", "Prepare for the synopsis presentation"],
    curriculum: ["Planning the synopsis: What examiners look for / Title, background and rationale / Objectives and research questions [Q]",
      "Core sections: Literature summary and gap / Methodology section / Timeline and references [F]",
      "Review and defence: Self-review checklist / Presenting the synopsis / Submit your synopsis draft [A]"] },
  { no: 12, slug: "spss-for-researchers", title: "SPSS for Researchers (Beginner to Intermediate)", subtitle: "Analyse your survey data correctly and read the output with confidence", price: 3499, compareAt: 3999, sale: true, badges: ["bestseller"],
    blurb: "From data entry to regression and reliability, with the exact output tables reviewers expect.",
    stage: 5, cat: "cat-data", level: "beginner", tools: ["SPSS"], by: ["u-vikram"],
    outcomes: ["Enter, clean and code survey data", "Run t-tests, ANOVA, correlation and regression", "Test reliability and run factor analysis", "Read and report SPSS output"],
    curriculum: ["Getting started: Interface, variables and data entry / Importing from Excel / Cleaning and coding data [Q]",
      "Descriptive and tests: Descriptive statistics and charts / t-tests and ANOVA / Correlation and regression [F]",
      "Reliability and reporting: Cronbach's alpha and EFA / Reading SPSS output / Analyse a dataset end to end [A]"] },
  { no: 13, slug: "sem-with-amos", title: "Structural Equation Modelling with AMOS", subtitle: "CFA, path models, mediation and moderation", price: 4499,
    blurb: "Build, fit and report SEM models, with a clear guide to every fit index.",
    stage: 5, cat: "cat-data", level: "advanced", tools: ["AMOS", "SPSS"], by: ["u-vikram"],
    outcomes: ["Draw and identify SEM models", "Run CFA and check validity", "Test hypotheses, mediation and moderation", "Report SEM results to journal standard"],
    curriculum: ["SEM foundations: What SEM can and cannot do / Path diagrams and notation / Model identification [Q]",
      "CFA and measurement: Confirmatory factor analysis in AMOS / Fit indices explained / Reliability, convergent and discriminant validity",
      "Structural model: Testing hypotheses / Mediation and moderation / Report an SEM study [A]"] },
  { no: 14, slug: "pls-sem-with-smartpls", title: "PLS-SEM with SmartPLS", subtitle: "Modelling with small samples and complex models", price: 4499, badges: ["new"],
    blurb: "Know when PLS-SEM fits, then assess measurement and structural models and bootstrap your results.",
    stage: 5, cat: "cat-data", level: "advanced", tools: ["SmartPLS"], by: ["u-vikram"],
    outcomes: ["Decide when to use PLS-SEM", "Assess measurement and structural models", "Bootstrap and interpret significance", "Report PLS-SEM to current guidelines"],
    curriculum: ["PLS-SEM basics: When to use PLS-SEM / Setting up a model in SmartPLS / Reflective vs formative constructs [Q]",
      "Assessing the model: Measurement model assessment / Structural model assessment / Bootstrapping and significance",
      "Advanced topics: Mediation and moderation in PLS / Reporting guidelines / Build and report a PLS model [A]"] },
  { no: 15, slug: "qualitative-research-nvivo", title: "Qualitative Research & Thematic Analysis with NVivo", subtitle: "From transcripts to themes, with a live analysis cohort", price: 3999, type: "cohort", badges: ["new"],
    blurb: "Design interviews, code in NVivo and write up trustworthy qualitative findings.",
    stage: 5, cat: "cat-data", level: "intermediate", tools: ["NVivo"], by: ["u-meena"],
    cohort: { startsAt: "2027-01-11T13:00:00.000Z", endsAt: "2027-03-01T13:00:00.000Z", seats: 40, seatsLeft: 28 },
    outcomes: ["Design interviews and focus groups", "Code and organise data in NVivo", "Develop themes systematically", "Write up findings with rigour"],
    curriculum: ["Qualitative foundations: Designing interviews and focus groups / Transcription and data preparation / Ethics in qualitative work [Q]",
      "Coding in NVivo: Importing and organising sources / First-cycle and second-cycle coding / From codes to themes [T]",
      "Analysis and writing: Queries and visualisations / Writing up findings / Live analysis clinic [L] / Code a transcript set [A]"] },
  { no: 16, slug: "data-analysis-r-python", title: "Data Analysis with R / Python for Social Science Researchers", subtitle: "Reproducible analysis without the licence fees", price: 3999, status: "draft",
    blurb: "Coming in Phase 2: analyse survey data with R and Python and produce reproducible reports.",
    stage: 5, cat: "cat-data", level: "intermediate", tools: ["R", "Python"], by: ["u-vikram"],
    outcomes: ["Set up R and RStudio", "Clean and visualise survey data", "Fit regression models", "Produce reproducible reports"],
    curriculum: ["Getting set up: Installing R and RStudio / Data frames and importing data / Cleaning data",
      "Analysis: Descriptive statistics and plots / Regression models / Reproducible reports",
      "Practice: Analyse a survey dataset [A]"] },
  { no: 17, slug: "academic-writing", title: "Academic Writing: Structure, Clarity & Argument", subtitle: "Write papers and chapters that reviewers can follow", price: 1999,
    blurb: "A practical writing course focused on structure, paragraphs and revision, not grammar drills.",
    stage: 6, cat: "cat-write", level: "beginner", by: ["u-ananya"],
    outcomes: ["Structure an academic argument", "Write clear, concise paragraphs", "Use sources without over-quoting", "Revise your own drafts"],
    curriculum: ["Writing foundations: Argument and structure / Paragraphs that work / Clear, concise sentences [Q]",
      "Academic style: Tone and voice / Using sources and avoiding over-quoting / Tables, figures and captions [F]",
      "Revising: Self-editing checklist / Using feedback / Revise a draft section [A]"] },
  { no: 18, slug: "publish-in-indexed-journals", title: "How to Publish in Indexed Journals", subtitle: "Journal selection, avoiding predatory journals, responding to reviewers", price: 2999, compareAt: 3499, sale: true, badges: ["bestseller"],
    blurb: "A step-by-step route from finished manuscript to accepted paper in a genuine indexed journal.",
    stage: 6, cat: "cat-write", level: "intermediate", by: ["u-ananya"],
    outcomes: ["Choose a suitable indexed journal", "Avoid predatory journals", "Prepare and submit a manuscript", "Respond to reviewers effectively"],
    curriculum: ["Choosing a journal: Understanding Scopus, WoS and UGC-CARE / Spotting predatory journals [Q] / Fit, scope and impact",
      "Submitting: Preparing the manuscript / Cover letter and submission system / Understanding peer review",
      "After submission: Reading reviewer comments / Writing the response letter [F] / Revise and resubmit plan [A]"] },
  { no: 19, slug: "presenting-at-conferences", title: "Presenting at Conferences", subtitle: "Get accepted, present well and network", price: 999,
    blurb: "Find genuine conferences, write a strong abstract and deliver a confident ten-minute talk.",
    stage: 6, cat: "cat-write", level: "beginner", by: ["u-ananya"],
    outcomes: ["Find genuine conferences", "Write an accepted abstract", "Structure a ten-minute talk", "Handle questions calmly"],
    curriculum: ["Before the conference: Finding genuine conferences / Writing an abstract / Preparing a poster or slides",
      "Presenting: Structuring a 10-minute talk / Delivery and handling questions [Q] / Networking and follow-up",
      "Practice: Record and review your talk [A]"] },
  { no: 20, slug: "structuring-your-thesis", title: "Structuring & Writing Your Thesis", subtitle: "Chapter by chapter, from outline to final draft", price: 2499,
    blurb: "Plan the thesis architecture and write each chapter with the right level of detail.",
    stage: 7, cat: "cat-thesis", level: "intermediate", by: ["u-ananya"],
    outcomes: ["Plan the thesis architecture", "Write methodology and results chapters", "Write discussion and conclusion", "Format and reference correctly"],
    curriculum: ["Thesis architecture: Chapter-by-chapter structure / Writing the introduction / Methodology and results chapters [F]",
      "Discussion and conclusion: Interpreting findings / Contributions and limitations / Writing the abstract [Q]",
      "Finishing: Formatting and referencing / Working through revisions / Draft your thesis outline [A]"] },
  { no: 21, slug: "plagiarism-similarity-citation", title: "Plagiarism, Similarity Reports & Proper Citation", subtitle: "Pass the similarity check honestly", price: 1299,
    blurb: "Understand how similarity checkers work and how to cite and paraphrase properly.",
    stage: 7, cat: "cat-thesis", level: "beginner", by: ["u-ananya"],
    outcomes: ["Understand types of plagiarism", "Read a similarity report", "Paraphrase and cite correctly", "Check your own thesis before submission"],
    curriculum: ["Understanding plagiarism: Types of plagiarism / How similarity checkers work / Reading a similarity report [Q]",
      "Citing properly: Paraphrasing correctly / Citation styles compared [F] / Self-plagiarism and reuse",
      "Before you submit: Checking your own thesis [A]"] },
  { no: 22, slug: "viva-voce-preparation", title: "Viva Voce Preparation", subtitle: "Walk in prepared, walk out finished", price: 1499, type: "hybrid",
    blurb: "Anticipate questions, rehearse in a mock viva and handle criticism calmly.",
    stage: 7, cat: "cat-thesis", level: "intermediate", by: ["u-ananya"],
    outcomes: ["Know what happens in a viva", "Anticipate difficult questions", "Rehearse in a mock viva", "Handle criticism calmly"],
    curriculum: ["Before the viva: What happens in a viva / Anticipating questions / Preparing your presentation [Q]",
      "Practice: Common difficult questions / Mock viva demonstration / Handling criticism calmly [L]",
      "On the day: Logistics and mindset / After the viva: corrections / Complete a mock viva [A]"] },
];

function faqs(): Course["faqs"] {
  return [
    { q: "How long do I have access?", a: "You get 12 months of access from the day you enrol, and your progress is always saved." },
    { q: "Will I get a certificate?", a: "Yes. A certificate with a verifiable ID is issued when you finish all lessons, pass the quizzes and submit the assignments." },
    { q: "Can I ask questions while I learn?", a: "Yes. Post a doubt under any lesson and an instructor or teaching assistant replies within 48 hours." },
  ];
}

function toCourse(d: Def): Course {
  const id = `c${String(d.no).padStart(2, "0")}`;
  const n = d.no;
  const type = d.type ?? "self_paced";
  const sections = buildSections(id, d.curriculum);
  return {
    id, slug: d.slug, title: d.title, subtitle: d.subtitle, description: `${d.subtitle}. ${d.blurb}`,
    outcomes: d.outcomes,
    audience: d.level === "advanced" ? ["Scholars analysing quantitative data", "Anyone preparing a journal submission"] : ["First- and second-year scholars", "Part-time and working scholars"],
    prerequisites: d.level === "advanced" ? ["Basic statistics and some experience with SPSS or similar software"] : d.level === "intermediate" ? ["Familiarity with basic research terms"] : ["None. You can start from zero."],
    faqs: faqs(), type, level: d.level, language: "English", stageId: d.stage, categoryId: d.cat,
    tools: d.tools ?? [], instructorIds: d.by, pricePaise: d.price * 100,
    compareAtPaise: d.compareAt ? d.compareAt * 100 : undefined, saleEndsAt: d.sale ? SALE_END : undefined,
    gstRateBp: 1800, accessDays: d.price === 0 ? null : 365, status: d.status ?? "published",
    publishedAt: `2026-${n < 8 ? "09" : n < 15 ? "10" : "11"}-${String(3 + ((n * 4) % 24)).padStart(2, "0")}T09:00:00.000Z`,
    rating: Math.round((4.5 + ((n * 7) % 5) / 10) * 10) / 10, ratingCount: 18 + ((n * 37) % 260),
    enrolmentCount: 60 + ((n * 83) % 900), hue: (d.stage * 40 + ((n * 13) % 40) + 160) % 360,
    badges: [...(d.badges ?? []), ...(type !== "self_paced" ? (["live"] as const) : [])],
    cohort: d.cohort, sequential: type === "cohort" || type === "hybrid" ? true : undefined,
    sections: type === "cohort" ? sections.map((sec, i) => ({ ...sec, lessons: sec.lessons.map((l) => ({ ...l, dripDays: i * 7 })) })) : sections,
  };
}

export const COURSES: Course[] = DEFS.map(toCourse);

/** Total minutes of a course (sum of its lessons). */
export function courseMinutes(course: Course): number {
  return course.sections.flatMap((s) => s.lessons).reduce((sum, l) => sum + l.durationMin, 0);
}

export const BUNDLES: Bundle[] = [
  { id: "b01", slug: "phd-starter-kit", title: "PhD Starter Kit", subtitle: "Everything for your first year", type: "journey", stageId: 1,
    description: "Plan your PhD, choose a topic, set up references and learn to search the literature.",
    courseIds: ["c01", "c02", "c03", "c04"], extras: [], pricePaise: 449900, isLearningPath: true, status: "published", hue: 190 },
  { id: "b02", slug: "literature-review-mastery", title: "Literature Review Mastery", subtitle: "Search, review and find the gap", type: "stage", stageId: 2,
    description: "Three courses and two live clinics that take you from search strings to a finished literature review.",
    courseIds: ["c04", "c05", "c06"], extras: ["2 live clinics"], pricePaise: 649900, isLearningPath: false, status: "published", hue: 215 },
  { id: "b03", slug: "coursework-ready", title: "Coursework Ready", subtitle: "UGC coursework, done properly", type: "stage", stageId: 4,
    description: "Research methodology, sampling, ethics and the synopsis, in one package.",
    courseIds: ["c07", "c09", "c10", "c11"], extras: [], pricePaise: 599900, isLearningPath: false, status: "published", hue: 250 },
  { id: "b04", slug: "quantitative-analysis-pro", title: "Quantitative Analysis Pro", subtitle: "SPSS + AMOS + SmartPLS", type: "tool", stageId: 5,
    description: "Questionnaire design through to SEM, with data clinics to review your own analysis.",
    courseIds: ["c08", "c12", "c13", "c14"], extras: ["Data analysis clinics"], pricePaise: 1299900, isLearningPath: false, status: "published", hue: 285 },
  { id: "b05", slug: "publish-your-research", title: "Publish Your Research", subtitle: "From draft to indexed journal", type: "stage", stageId: 6,
    description: "Academic writing and publishing, plus one expert work review of your manuscript.",
    courseIds: ["c17", "c18"], extras: ["1 work review"], pricePaise: 449900, isLearningPath: false, status: "published", hue: 320 },
  { id: "b06", slug: "complete-phd-journey", title: "Complete PhD Journey", subtitle: "Every course, every stage", type: "journey",
    description: "All launch courses in roadmap order, with a learning-path certificate and Pro membership benefits.",
    courseIds: ["c01", "c02", "c03", "c04", "c05", "c06", "c07", "c08", "c09", "c10", "c11", "c12", "c13", "c14", "c15", "c17", "c18", "c19", "c20", "c21", "c22"],
    extras: ["Pro membership for 12 months"], pricePaise: 2999900, isLearningPath: true, status: "published", hue: 15 },
];

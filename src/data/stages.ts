import type { PhdStage } from "~/lib/types";

// FR-ROAD-01: the default PhD journey stages, configurable by admin.
export const STAGES: PhdStage[] = [
  { id: 0, slug: "pre-phd", title: "Pre-PhD", summary: "Entrance exams, the research proposal and the interview.",
    outcomes: ["Prepare for entrance tests and interviews", "Draft a convincing research proposal", "Choose a supervisor and institution wisely"] },
  { id: 1, slug: "getting-started", title: "Getting started", summary: "Reading habits, reference management and choosing a researchable topic.",
    outcomes: ["Plan the PhD and manage your supervisor relationship", "Set up reference management", "Shortlist a researchable topic"] },
  { id: 2, slug: "literature-review", title: "Literature review", summary: "Searching, reading, reviewing systematically and finding the research gap.",
    outcomes: ["Search Scopus, Web of Science and Google Scholar systematically", "Build a literature matrix", "Identify and justify a research gap"] },
  { id: 3, slug: "research-design", title: "Research design", summary: "Methodology, sampling, hypotheses and questionnaire design.",
    outcomes: ["Choose an appropriate research design", "Plan sampling and sample size", "Design and pilot a questionnaire"] },
  { id: 4, slug: "coursework-synopsis", title: "Coursework and synopsis", summary: "UGC coursework, Research and Publication Ethics, and writing the synopsis.",
    outcomes: ["Complete UGC-aligned research methodology coursework", "Understand Research and Publication Ethics", "Write and defend a synopsis"] },
  { id: 5, slug: "data-analysis", title: "Data collection and analysis", summary: "Quantitative and qualitative analysis with SPSS, AMOS, SmartPLS and NVivo.",
    outcomes: ["Clean and analyse data correctly", "Run and interpret SEM", "Code and theme qualitative data"] },
  { id: 6, slug: "writing-publishing", title: "Writing and publishing", summary: "Papers, genuine journals and conferences.",
    outcomes: ["Write with structure, clarity and argument", "Pick indexed journals and avoid predatory ones", "Respond to reviewers"] },
  { id: 7, slug: "thesis-viva", title: "Thesis and viva", summary: "Structuring the thesis, similarity checks, submission and viva preparation.",
    outcomes: ["Structure and write the thesis", "Handle plagiarism and citation properly", "Prepare for the viva voce"] },
];

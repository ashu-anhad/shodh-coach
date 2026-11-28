import type { Category } from "~/lib/types";

export const CATEGORIES: Category[] = [
  { id: "cat-start", slug: "getting-started", name: "Getting started" },
  { id: "cat-lit", slug: "literature-review", name: "Literature review" },
  { id: "cat-design", slug: "research-design", name: "Research design and ethics" },
  { id: "cat-data", slug: "data-analysis", name: "Data analysis" },
  { id: "cat-write", slug: "writing-publishing", name: "Writing and publishing" },
  { id: "cat-thesis", slug: "thesis-viva", name: "Thesis and viva" },
];

export const DISCIPLINES = [
  "Management", "Commerce", "Economics", "Education", "Psychology", "Sociology",
  "Other social sciences", "Other",
];
export const TOOLS = [
  "SPSS", "AMOS", "SmartPLS", "R", "Python", "NVivo", "ATLAS.ti", "Excel", "Zotero", "Mendeley", "VOSviewer",
];
export const CHALLENGES = [
  "Choosing a topic", "Finding literature", "Research design", "Statistics", "Qualitative analysis",
  "Academic writing", "Publishing", "Motivation and time", "Supervisor relationship",
];
export const GOALS = [
  "Complete coursework", "Write my synopsis", "Publish a paper", "Finish my thesis",
  "Prepare for the viva", "Build analysis skills",
];
export const STATUSES: { value: string; label: string; stageId: number }[] = [
  { value: "aspirant", label: "Aspirant (not yet enrolled)", stageId: 0 },
  { value: "year_1", label: "Year 1", stageId: 1 },
  { value: "year_2", label: "Year 2", stageId: 3 },
  { value: "year_3", label: "Year 3", stageId: 5 },
  { value: "year_4", label: "Year 4 or later", stageId: 6 },
  { value: "thesis_writing", label: "Writing the thesis", stageId: 7 },
  { value: "submitted", label: "Thesis submitted", stageId: 7 },
];

// GST state codes (place of supply). The seller state is set in admin settings.
export const STATES: { code: string; name: string }[] = [
  ["01", "Jammu and Kashmir"], ["02", "Himachal Pradesh"], ["03", "Punjab"], ["04", "Chandigarh"],
  ["05", "Uttarakhand"], ["06", "Haryana"], ["07", "Delhi"], ["08", "Rajasthan"], ["09", "Uttar Pradesh"],
  ["10", "Bihar"], ["11", "Sikkim"], ["12", "Arunachal Pradesh"], ["13", "Nagaland"], ["14", "Manipur"],
  ["15", "Mizoram"], ["16", "Tripura"], ["17", "Meghalaya"], ["18", "Assam"], ["19", "West Bengal"],
  ["20", "Jharkhand"], ["21", "Odisha"], ["22", "Chhattisgarh"], ["23", "Madhya Pradesh"], ["24", "Gujarat"],
  ["26", "Dadra and Nagar Haveli and Daman and Diu"], ["27", "Maharashtra"], ["29", "Karnataka"],
  ["30", "Goa"], ["31", "Lakshadweep"], ["32", "Kerala"], ["33", "Tamil Nadu"], ["34", "Puducherry"],
  ["35", "Andaman and Nicobar Islands"], ["36", "Telangana"], ["37", "Andhra Pradesh"], ["38", "Ladakh"],
].map(([code, name]) => ({ code, name }));
export const SELLER_STATE_CODE = "27";

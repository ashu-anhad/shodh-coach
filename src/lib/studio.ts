import { can } from "./permissions";
import { allLessons } from "./selectors";
import type { AppState, Course, Quiz, QuizQuestion, User } from "./types";

export const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 80);

/** Which courses a studio user can see: managers all, instructors their own, teaching assistants all published ones. */
export function scopedCourses(state: AppState, user: User | null | undefined): Course[] {
  if (!user) return [];
  if (can(user, "course.manage")) return state.courses;
  if (can(user, "course.manage_own")) return state.courses.filter((c) => c.instructorIds.includes(user.id));
  if (can(user, "doubt.answer") || can(user, "assignment.grade")) return state.courses.filter((c) => c.status === "published");
  return [];
}

export function canEditCourse(user: User | null | undefined, course: Course): boolean {
  if (!user) return false;
  return can(user, "course.manage") || (can(user, "course.manage_own") && course.instructorIds.includes(user.id));
}

export type EditorStep = "basics" | "curriculum" | "pricing" | "page";
export interface Readiness {
  ok: boolean;
  problems: string[];
  /** The same problems, each with the editor step where it is fixed. */
  items: { step: EditorStep; text: string }[];
}

/** What a course needs before it can be submitted or published (FR-INS-09). */
export function courseReadiness(state: Pick<AppState, "quizzes">, c: Course): Readiness {
  const items: Readiness["items"] = [];
  const add = (step: EditorStep, text: string) => items.push({ step, text });
  const lessons = allLessons(c);
  if (c.title.trim().length < 5) add("basics", "Add a title of at least 5 characters.");
  if (c.description.trim().length < 50) add("basics", "Write a description of at least 50 characters.");
  if (c.outcomes.filter((o) => o.trim()).length < 1) add("basics", "Add at least one learning outcome.");
  if (c.instructorIds.length < 1) add("basics", "Choose at least one instructor.");
  if (c.sections.length < 1 || lessons.length < 3) add("curriculum", "Add at least 3 lessons in a section.");
  if (!lessons.some((l) => l.isPreview)) add("curriculum", "Mark at least one lesson as a free preview.");
  if (lessons.some((l) => l.type === "video" && !l.youtubeId)) add("curriculum", "Add a YouTube link to every video lesson.");
  for (const l of lessons) {
    if (l.type === "quiz" && !(state.quizzes.find((q) => q.id === l.quizId)?.questions.length)) add("curriculum", `Add questions to the quiz “${l.title}”.`);
  }
  if (c.compareAtPaise !== undefined && c.compareAtPaise <= c.pricePaise) add("pricing", "The original price must be higher than the sale price.");
  return { ok: items.length === 0, problems: items.map((i) => i.text), items };
}

// ---- CSV ----

/** Reads CSV text into rows. Handles quoted fields with commas, doubled quotes and line breaks inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

export function toCsv(rows: (string | number)[][]): string {
  const esc = (v: string | number) => (/[",\n\r]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return rows.map((r) => r.map(esc).join(",")).join("\n");
}

/**
 * Quiz questions from CSV: `question, options, correct, explanation[, type]`. Options are separated by `|`; correct
 * answers are 1-based option numbers separated by `|`. The type is guessed from the answers when left out.
 */
export function parseQuizCsv(text: string, quizId: string): { questions: QuizQuestion[]; errors: string[] } {
  const rows = parseCsv(text);
  const errors: string[] = [];
  const questions: QuizQuestion[] = [];
  const start = rows[0]?.[0]?.trim().toLowerCase() === "question" ? 1 : 0;
  rows.slice(start).forEach((r, i) => {
    const line = i + start + 1;
    const [q = "", opts = "", correct = "", explanation = "", type = ""] = r.map((c) => c.trim());
    const options = opts.split("|").map((o) => o.trim()).filter(Boolean);
    const right = correct.split("|").map((n) => Number(n.trim())).filter((n) => n);
    if (!q) return void errors.push(`Row ${line}: the question is empty.`);
    if (options.length < 2) return void errors.push(`Row ${line}: give at least two options separated by |.`);
    if (right.length === 0 || right.some((n) => !Number.isInteger(n) || n < 1 || n > options.length)) return void errors.push(`Row ${line}: the correct answer must be option numbers between 1 and ${options.length}.`);
    const kind = ["single", "multi", "true_false"].includes(type) ? (type as QuizQuestion["type"]) : right.length > 1 ? "multi" : options.length === 2 && /^true$/i.test(options[0]) ? "true_false" : "single";
    if (kind !== "multi" && right.length > 1) return void errors.push(`Row ${line}: only a multiple-answer question can have several correct options.`);
    const id = `${quizId}-q${questions.length + 1}`;
    questions.push({ id, type: kind, text: q, options: options.map((text2, n) => ({ id: `${id}-o${n + 1}`, text: text2 })), correct: right.map((n) => `${id}-o${n}`), explanation: explanation || "No explanation given." });
  });
  if (rows.length - start === 0) errors.push("The file has no questions.");
  return { questions, errors };
}

export function quizToCsv(q: Quiz): string {
  return toCsv([["question", "options", "correct", "explanation", "type"], ...q.questions.map((x) => [x.text, x.options.map((o) => o.text).join("|"), x.correct.map((c) => x.options.findIndex((o) => o.id === c) + 1).join("|"), x.explanation, x.type])]);
}

// ---- Grading ----

export const RUBRIC_MAX = 5;
/** Rubric scores (0 to 5 per criterion) as a percentage. */
export function rubricGrade(scores: number[]): number {
  if (scores.length === 0) return 0;
  return Math.round((scores.reduce((a, b) => a + b, 0) / (scores.length * RUBRIC_MAX)) * 100);
}

// ---- Insights ----

export interface CourseInsights {
  enrolled: number;
  completed: number;
  completionPct: number;
  avgProgressPct: number;
  avgQuizPct: number | null;
  revenuePaise: number;
  openDoubts: number;
  pendingGrading: number;
}

export function courseInsights(state: AppState, course: Course): CourseInsights {
  const lessons = allLessons(course);
  const enrols = state.enrolments.filter((e) => e.courseId === course.id && e.status === "active");
  const done = (uid: string) => state.progress.filter((p) => p.userId === uid && p.courseId === course.id && p.status === "completed").length;
  const progress = enrols.map((e) => (lessons.length ? (done(e.userId) / lessons.length) * 100 : 0));
  const best = new Map<string, number>();
  for (const a of state.quizAttempts.filter((x) => x.courseId === course.id)) best.set(`${a.userId}:${a.quizId}`, Math.max(best.get(`${a.userId}:${a.quizId}`) ?? 0, a.scorePct));
  const scores = [...best.values()];
  const assignmentIds = new Set(state.assignments.filter((a) => a.courseId === course.id).map((a) => a.id));
  return {
    enrolled: enrols.length,
    completed: enrols.filter((e) => e.completedAt).length,
    completionPct: enrols.length ? Math.round((enrols.filter((e) => e.completedAt).length / enrols.length) * 100) : 0,
    avgProgressPct: progress.length ? Math.round(progress.reduce((a, b) => a + b, 0) / progress.length) : 0,
    avgQuizPct: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
    revenuePaise: state.orders.filter((o) => o.status === "paid" || o.status === "partially_refunded").flatMap((o) => o.items).filter((i) => i.type === "course" && i.id === course.id).reduce((s, i) => s + i.totalPaise, 0),
    openDoubts: state.doubts.filter((d) => d.courseId === course.id && d.status !== "resolved").length,
    pendingGrading: state.submissions.filter((s) => assignmentIds.has(s.assignmentId) && s.status === "submitted").length,
  };
}

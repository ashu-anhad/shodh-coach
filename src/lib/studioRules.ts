import { AppError } from "./errors";
import { isYouTubeId } from "./youtube";
import type { Assignment, Course, Quiz, Section } from "./types";

/*
 * The rules for authoring a course, in one place. The demo services (in the browser) and the backend both call these,
 * so a course that is valid in one is valid in the other and the messages are identical.
 */

export function checkNewCourseTitle(title: string) {
  if (title.trim().length < 5) throw new AppError("title_required", "Give the course a title of at least 5 characters.", 422);
}

/** The "New course" form: a title, and optionally the stage, category and price (whole paise, 0 for free). */
export function checkNewCourse(input: { title: string; pricePaise?: number }) {
  checkNewCourseTitle(input.title);
  if (input.pricePaise !== undefined && (!Number.isInteger(input.pricePaise) || input.pricePaise < 0)) throw new AppError("bad_price", "The price must be zero or more.", 422);
}

/** `next` is the course as it would be after the change. */
export function checkCourseDetails(next: Pick<Course, "title" | "pricePaise" | "compareAtPaise" | "saleEndsAt" | "accessDays" | "slug" | "seoTitle" | "seoDescription" | "instructorIds">, opts: { slugChanged: boolean; slugTaken: boolean }) {
  if (next.title.trim().length < 5) throw new AppError("title_required", "The title needs at least 5 characters.", 422);
  if (!Number.isInteger(next.pricePaise) || next.pricePaise < 0) throw new AppError("bad_price", "The price must be zero or more.", 422);
  if (next.compareAtPaise !== undefined && next.compareAtPaise <= next.pricePaise) throw new AppError("bad_compare", "The original price must be higher than the sale price. Leave it empty for no sale.", 422);
  if (next.saleEndsAt && !next.compareAtPaise) throw new AppError("sale_needs_price", "Add the original price to run a sale.", 422);
  if (next.accessDays !== null && next.accessDays !== undefined && next.accessDays < 1) throw new AppError("bad_access", "Access must be at least 1 day, or lifetime.", 422);
  if (opts.slugChanged) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(next.slug)) throw new AppError("bad_slug", "The web address can only use lowercase letters, numbers and hyphens.", 422);
    if (opts.slugTaken) throw new AppError("slug_taken", "That web address is already used by another course.", 409);
  }
  if (next.seoTitle && next.seoTitle.length > 70) throw new AppError("seo_title", "Keep the SEO title under 70 characters.", 422);
  if (next.seoDescription && next.seoDescription.length > 160) throw new AppError("seo_desc", "Keep the SEO description under 160 characters.", 422);
  if (next.instructorIds.length === 0) throw new AppError("instructor_required", "A course needs at least one instructor.", 422);
}

export function checkCurriculum(sections: Section[]) {
  if (sections.length === 0) throw new AppError("no_sections", "Keep at least one section.", 422);
  const seen = new Set<string>();
  const seenSections = new Set<string>();
  for (const s of sections) {
    if (s.title.trim().length < 2) throw new AppError("section_title", "Every section needs a title.", 422);
    if (seenSections.has(s.id)) throw new AppError("duplicate", "A section appears twice.", 422);
    seenSections.add(s.id);
    for (const l of s.lessons) {
      if (l.title.trim().length < 2) throw new AppError("lesson_title", "Every lesson needs a title.", 422);
      if (seen.has(l.id)) throw new AppError("duplicate", "A lesson appears twice.", 422);
      seen.add(l.id);
      if (!Number.isFinite(l.durationMin) || l.durationMin < 0 || l.durationMin > 600) throw new AppError("duration", `“${l.title}”: the length must be between 0 and 600 minutes.`, 422);
      if (l.dripDays !== undefined && (l.dripDays < 0 || !Number.isInteger(l.dripDays))) throw new AppError("drip", `“${l.title}”: release days must be a whole number of 0 or more.`, 422);
      if (l.type === "link" && l.url && !/^https?:\/\//.test(l.url)) throw new AppError("url", `“${l.title}”: the link must start with http:// or https://.`, 422);
      if (l.youtubeId !== undefined && !isYouTubeId(l.youtubeId)) throw new AppError("youtube", `“${l.title}”: that is not a YouTube video link.`, 422);
    }
  }
}

export function checkQuiz(quiz: Pick<Quiz, "passPct" | "questions">) {
  if (quiz.passPct < 1 || quiz.passPct > 100) throw new AppError("pass_mark", "The pass mark must be between 1 and 100.", 422);
  for (const [i, q] of quiz.questions.entries()) {
    if (q.text.trim().length < 3) throw new AppError("question", `Question ${i + 1} needs text.`, 422);
    if (q.options.length < 2 || q.options.some((o) => !o.text.trim())) throw new AppError("options", `Question ${i + 1} needs at least two options, all filled in.`, 422);
    if (q.correct.length === 0) throw new AppError("correct", `Question ${i + 1} needs a correct answer.`, 422);
    if (q.type !== "multi" && q.correct.length > 1) throw new AppError("correct", `Question ${i + 1} can have only one correct answer.`, 422);
  }
}

export function checkAssignment(a: Pick<Assignment, "brief" | "rubric" | "maxMb">) {
  if (a.brief.trim().length < 20) throw new AppError("brief", "Describe the task in at least 20 characters.", 422);
  if (a.rubric.filter((r) => r.trim()).length < 1) throw new AppError("rubric", "Add at least one marking criterion.", 422);
  if (a.maxMb < 1 || a.maxMb > 25) throw new AppError("size", "The file limit must be between 1 and 25 MB.", 422);
}

import type { Tone } from "~/components/ui/Card";
import type { Course } from "~/lib/types";

export const COURSE_STATUS: Record<Course["status"], { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" }, in_review: { label: "In review", tone: "warning" }, published: { label: "Published", tone: "success" },
  unlisted: { label: "Unlisted", tone: "neutral" }, archived: { label: "Archived", tone: "danger" },
};

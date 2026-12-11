import type { Tone } from "~/components/ui/Card";
import { STATUS_TEXT } from "~/lib/courseLifecycle";
import type { Course } from "~/lib/types";

const TONE: Record<Course["status"], Tone> = { draft: "neutral", in_review: "warning", published: "success", unlisted: "accent", archived: "danger" };

export const COURSE_STATUS: Record<Course["status"], { label: string; tone: Tone; help: string }> = Object.fromEntries(
  (Object.keys(TONE) as Course["status"][]).map((s) => [s, { label: STATUS_TEXT[s].label, tone: TONE[s], help: STATUS_TEXT[s].help }]),
) as Record<Course["status"], { label: string; tone: Tone; help: string }>;

import { videoHandlers } from "~/server/videoHandlers";

export const dynamic = "force-dynamic";

export const POST = videoHandlers.saveLessonFile;
export const DELETE = videoHandlers.removeLessonFile;

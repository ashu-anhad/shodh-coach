import { z } from "zod";

import { AppError } from "~/lib/errors";
import { route, type Ctx } from "./api";
import { readAttachmentForm } from "./uploads";
import * as video from "./video";

const viewer = (c: Ctx<unknown>) => ({ id: c.user!.id, permissions: c.user!.permissions });

export const videoHandlers = {
  /** Studio: a form with the lesson's PDF or file in `files` (and `data` = {}). */
  saveLessonFile: route({ permission: ["course.manage_own", "course.manage"] }, async (c) => {
    const { files } = await readAttachmentForm(c.req, z.object({}).passthrough());
    if (files.length !== 1) throw new AppError("one_file", "Attach one file.", 422);
    return video.saveLessonFile(c.db, viewer(c), c.params.id, files[0]);
  }),
  removeLessonFile: route({ permission: ["course.manage_own", "course.manage"] }, async (c) => { await video.removeLessonFile(c.db, viewer(c), c.params.id); return { ok: true }; }),
  lessonFile: route({ optionalAuth: true }, async (c) => video.lessonFile(c.db, c.user ? viewer(c) : null, c.params.id)),

  /** The YouTube id (scrambled) of a lesson, a live stream or a recording, after the access check. */
  lessonPlayback: route({ optionalAuth: true }, async (c) => video.lessonPlayback(c.db, c.user ? viewer(c) : null, c.params.id)),
  recordingPlayback: route({ auth: true }, async (c) => video.recordingPlayback(c.db, viewer(c), c.params.id)),
  streamPlayback: route({ auth: true }, async (c) => video.streamPlayback(c.db, viewer(c), c.params.id)),
};

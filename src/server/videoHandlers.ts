import { z } from "zod";

import { AppError } from "~/lib/errors";
import { json, route, type Ctx } from "./api";
import { loadEnv } from "./env";
import { mockProviders, videoProvider } from "./providers";
import { readAttachmentForm } from "./uploads";
import * as video from "./video";

const owner = z.object({ ownerType: z.enum(["lesson", "session"]), ownerId: z.string().regex(/^[\w-]{1,80}$/) });
const STUDIO = ["course.manage_own", "course.manage", "session.manage_own", "session.manage"];
const viewer = (c: Ctx<unknown>) => ({ id: c.user!.id, permissions: c.user!.permissions });
const ownerFrom = (url: URL): video.VideoOwner => {
  const parsed = owner.safeParse({ ownerType: url.searchParams.get("ownerType"), ownerId: url.searchParams.get("ownerId") });
  if (!parsed.success) throw new AppError("invalid_input", "Say which lesson or session.", 422);
  return { type: parsed.data.ownerType, id: parsed.data.ownerId };
};

export const videoHandlers = {
  /** Studio: a one-time Mux upload URL for a lesson video or a session recording. */
  startUpload: route({ permission: STUDIO, body: owner.extend({ fileName: z.string().min(1).max(200) }) }, async (c) =>
    video.startUpload(c.db, videoProvider(), viewer(c), { type: c.body.ownerType, id: c.body.ownerId }, c.body.fileName, loadEnv().APP_URL)),
  status: route({ permission: STUDIO }, async (c) => ({ status: await video.videoStatus(c.db, videoProvider(), viewer(c), ownerFrom(new URL(c.req.url))) })),
  remove: route({ permission: STUDIO }, async (c) => { await video.removeVideo(c.db, viewer(c), ownerFrom(new URL(c.req.url))); return { ok: true }; }),

  /** Studio: a form with the lesson's PDF or file in `files` (and `data` = {}). */
  saveLessonFile: route({ permission: ["course.manage_own", "course.manage"] }, async (c) => {
    const { files } = await readAttachmentForm(c.req, z.object({}).passthrough());
    if (files.length !== 1) throw new AppError("one_file", "Attach one file.", 422);
    return video.saveLessonFile(c.db, viewer(c), c.params.id, files[0]);
  }),
  removeLessonFile: route({ permission: ["course.manage_own", "course.manage"] }, async (c) => { await video.removeLessonFile(c.db, viewer(c), c.params.id); return { ok: true }; }),
  lessonFile: route({ optionalAuth: true }, async (c) => video.lessonFile(c.db, c.user ? viewer(c) : null, c.params.id)),

  lessonPlayback: route({ optionalAuth: true }, async (c) => video.lessonPlayback(c.db, videoProvider(), c.user ? viewer(c) : null, c.params.id)),
  recordingPlayback: route({ auth: true }, async (c) => video.recordingPlayback(c.db, videoProvider(), viewer(c), c.params.id)),

  /** Mux webhooks: the signature is checked on the raw body before anything is read from it. */
  webhook: route({}, async (c) => {
    const raw = await c.req.text();
    if (raw.length > 1_000_000) throw new AppError("too_large", "The request is too large.", 413);
    await video.handleMuxWebhook(c.db, videoProvider(), raw, c.req.headers.get("mux-signature") ?? "");
    return json({ ok: true });
  }),

  /** Development only, with the mock video provider: the browser's upload lands here and the video becomes "ready". */
  devUpload: route({}, async (c) => {
    const env = loadEnv();
    if (env.VIDEO_PROVIDER !== "mock" || env.NODE_ENV === "production") throw new AppError("not_found", "Not found.", 404);
    await c.req.arrayBuffer().catch(() => undefined); // the file itself is not kept
    await video.devCompleteUpload(c.db, mockProviders().video, c.params.id);
    return json({ ok: true });
  }),
};

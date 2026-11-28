import { z } from "zod";

import { AppError } from "~/lib/errors";
import { route, type Ctx } from "../api";
import { clientIp, limit } from "../auth/rate";
import { MAX_FILE_BYTES } from "../providers/files";
import * as learning from "./service";

const id = z.string().regex(/^[\w-]{1,64}$/);
const me = (c: Ctx<unknown>) => c.user!.id;
const answers = z.record(z.string().max(100), z.array(z.string().max(120)).max(10)).refine((a) => Object.keys(a).length <= 200, "Too many answers.");

/** Reads the multipart assignment form: the answer text, an optional file, and whether to keep the file sent before. */
async function assignmentForm(req: Request) {
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_FILE_BYTES + 100_000) throw new AppError("file_too_large", `Files can be at most ${MAX_FILE_BYTES / 1024 / 1024} MB.`, 413);
  if (!(req.headers.get("content-type") ?? "").includes("multipart/form-data")) throw new AppError("unsupported_media_type", "Send the assignment as a form.", 415);
  let form: FormData;
  try { form = await req.formData(); } catch { throw new AppError("invalid_input", "The form could not be read.", 400); }
  const text = form.get("text");
  const file = form.get("file");
  if (typeof text !== "string") throw new AppError("invalid_input", "Write your answer.", 422);
  const upload = file instanceof File && file.size > 0 ? { name: file.name.slice(0, 200), mime: file.type, data: Buffer.from(await file.arrayBuffer()) } : undefined;
  if (upload && upload.data.length > MAX_FILE_BYTES) throw new AppError("file_too_large", `Files can be at most ${MAX_FILE_BYTES / 1024 / 1024} MB.`, 413);
  return { text, file: upload, keepFile: form.get("keepFile") !== "false" };
}

export const learningHandlers = {
  mine: route({ auth: true }, async (c) => learning.myLearning(c.db, me(c))),
  enrol: route({ auth: true, body: z.object({ courseId: id }) }, async (c) => { await learning.enrolFree(c.db, me(c), c.body.courseId); return learning.myLearning(c.db, me(c)); }),
  progress: route({ auth: true, body: z.object({ positionSec: z.number().min(0).max(36_000) }) }, async (c) => ({ completed: await learning.saveProgress(c.db, me(c), c.params.id, c.body.positionSec) })),
  complete: route({ auth: true, body: z.object({ complete: z.boolean() }) }, async (c) => { await learning.setLessonComplete(c.db, me(c), c.params.id, c.body.complete); return { ok: true }; }),
  quiz: route({ auth: true, body: z.object({ answers }) }, async (c) => learning.submitQuiz(c.db, me(c), c.params.id, c.body.answers)),
  assignment: route({ auth: true }, async (c) => { await limit(c.db, `upload:${me(c)}`, 30, 3600, new Date(), "Too many uploads. Please wait a while and try again."); return { submission: await learning.submitAssignment(c.db, me(c), c.params.id, await assignmentForm(c.req)) }; }),
  review: route({ auth: true, body: z.object({ courseId: id, rating: z.number().int(), text: z.string().max(5000) }) }, async (c) => ({ review: await learning.saveReview(c.db, me(c), c.body) })),
  nameCorrection: route({ auth: true, body: z.object({ name: z.string().max(200) }) }, async (c) => ({ certificate: await learning.requestNameCorrection(c.db, me(c), c.params.id, c.body.name) })),
  readNotifications: route({ auth: true, body: z.object({ ids: z.array(z.string().max(64)).max(200).optional() }) }, async (c) => { await learning.markNotificationsRead(c.db, me(c), c.body.ids); return { ok: true }; }),
  verify: route({}, async (c) => { await limit(c.db, `cert:verify:${clientIp(c.req)}`, 30, 60, new Date(), "Too many checks. Wait a minute and try again."); return { certificate: await learning.verifyCertificate(c.db, decodeURIComponent(c.params.no).slice(0, 40)) }; }),
  /** Always sent as a download, never displayed in the browser (SEC-09). */
  submissionFile: route({ auth: true }, async (c) => {
    const { filename, data } = await learning.submissionFile(c.db, c.user!, c.params.id);
    return new Response(new Uint8Array(data), { headers: { "content-type": "application/octet-stream", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`, "x-content-type-options": "nosniff", "cache-control": "private, no-store" } });
  }),
};

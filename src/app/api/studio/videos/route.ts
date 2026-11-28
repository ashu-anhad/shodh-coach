import { videoHandlers } from "~/server/videoHandlers";

export const dynamic = "force-dynamic";

export const POST = videoHandlers.startUpload;
export const GET = videoHandlers.status;
export const DELETE = videoHandlers.remove;

import { liveHandlers } from "~/server/live/handlers";

export const dynamic = "force-dynamic";

export const GET = liveHandlers.studioSessions;
export const POST = liveHandlers.createSession;

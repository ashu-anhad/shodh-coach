import { unscrambleId } from "~/lib/youtube";
import { api } from "./client";

/*
 * Video in API mode: lessons, live streams and recordings are YouTube videos. The server checks access and returns the
 * video id scrambled; it is unscrambled here only when the player needs it.
 */

const idFrom = async (path: string) => {
  const { v } = await api<{ v: string }>("GET", path);
  const id = unscrambleId(v);
  if (!id) throw new Error("The video could not be loaded.");
  return id;
};

export const lessonVideoId = (lessonId: string) => idFrom(`/api/learn/lessons/${encodeURIComponent(lessonId)}/playback`);
export const recordingVideoId = (sessionId: string) => idFrom(`/api/live/${encodeURIComponent(sessionId)}/recording`);
export const streamVideoId = (sessionId: string) => idFrom(`/api/live/${encodeURIComponent(sessionId)}/stream`);

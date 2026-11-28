import { AppError } from "~/lib/errors";
import { api } from "./client";

/*
 * Video in API mode. Uploads go from the browser straight to Mux (or, without Mux, to a development route), never through
 * our functions, so large files are fine. Playback needs a short-lived token the server gives after checking access.
 */

export type VideoOwner = { type: "lesson" | "session"; id: string };
export interface VideoState { status: "none" | "waiting" | "processing" | "ready" | "errored"; fileName?: string; durationSec?: number; error?: string }
export interface Playback { playbackId: string; token: string; durationSec?: number; expiresAt: string }

const qs = (o: VideoOwner) => `ownerType=${o.type}&ownerId=${encodeURIComponent(o.id)}`;

export async function videoStatus(owner: VideoOwner): Promise<VideoState> {
  return (await api<{ status: VideoState }>("GET", `/api/studio/videos?${qs(owner)}`)).status;
}

export async function removeVideo(owner: VideoOwner): Promise<void> {
  await api("DELETE", `/api/studio/videos?${qs(owner)}`);
}

/** Asks for an upload URL, then sends the file there with progress (0 to 100). Resolves when the file is uploaded; Mux then processes it. */
export async function uploadVideo(owner: VideoOwner, file: File, onProgress: (pct: number) => void, signal?: AbortSignal): Promise<void> {
  const { uploadUrl } = await api<{ uploadUrl: string }>("POST", "/api/studio/videos", { ownerType: owner.type, ownerId: owner.id, fileName: file.name });
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new AppError("upload_failed", "The upload did not finish. Try again.", xhr.status)));
    xhr.onerror = () => reject(new AppError("network", "The upload was interrupted. Check your connection and try again.", 0));
    xhr.onabort = () => reject(new AppError("aborted", "Upload cancelled.", 0));
    signal?.addEventListener("abort", () => xhr.abort());
    xhr.send(file);
  });
  onProgress(100);
}

export const lessonPlayback = (lessonId: string) => api<Playback>("GET", `/api/learn/lessons/${encodeURIComponent(lessonId)}/playback`);
export const recordingPlayback = (sessionId: string) => api<Playback>("GET", `/api/live/${encodeURIComponent(sessionId)}/recording`);

/** Development (mock video): playback ids that only the stand-in player can show. */
export const isMockPlayback = (p: Playback) => p.playbackId.startsWith("mock-");

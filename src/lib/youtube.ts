/*
 * YouTube videos for lessons, live sessions and their recordings (decision 2026-12-12: YouTube replaces Mux).
 * Videos live on the founder's channel as Unlisted; ShodhCoach stores only the 11-character video id and hands it to a
 * viewer after the server's access check, scrambled, when they press Play. Used by the browser and the server alike.
 */

const ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * The video id from anything a person might paste: a watch, share, live, shorts or embed link, a studio link, or the id itself.
 * Returns null when it is not a YouTube video.
 */
export function parseYouTubeId(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  if (ID.test(s)) return s;
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
  const host = url.hostname.toLowerCase().replace(/^(www\.|m\.|music\.)/, "");
  let id: string | null | undefined;
  if (host === "youtu.be") id = url.pathname.split("/")[1];
  else if (host === "youtube.com" || host === "youtube-nocookie.com" || host === "studio.youtube.com") {
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "watch") id = url.searchParams.get("v");
    else if (["live", "shorts", "embed", "v", "e"].includes(parts[0])) id = parts[1];
    else if (parts[0] === "video") id = parts[1]; // studio.youtube.com/video/<id>/edit
  }
  return id && ID.test(id) ? id : null;
}

export const isYouTubeId = (id: string | undefined | null): id is string => !!id && ID.test(id);
export const youTubeWatchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;
export const youTubeThumb = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

/*
 * The id travels scrambled so it is not readable in our API replies at a glance. This is friction, not security: the
 * browser must give YouTube's player the plain id, so anyone with developer tools can still find it.
 */
const KEY = "ShodhCoach-video";
const xor = (s: string) => Array.from(s, (ch, i) => String.fromCharCode(ch.charCodeAt(0) ^ KEY.charCodeAt(i % KEY.length))).join("");
const b64 = (s: string) => (typeof btoa === "function" ? btoa(s) : Buffer.from(s, "binary").toString("base64"));
const unb64 = (s: string) => (typeof atob === "function" ? atob(s) : Buffer.from(s, "base64").toString("binary"));

export const scrambleId = (id: string) => b64(xor(id)).split("").reverse().join("");
export function unscrambleId(v: string): string | null {
  try { const id = xor(unb64(v.split("").reverse().join(""))); return isYouTubeId(id) ? id : null; } catch { return null; }
}

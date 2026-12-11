"use client";

import { useEffect, useRef } from "react";

/*
 * YouTube's own player, unchanged (YouTube's developer policies: no overlays, no hidden branding), in privacy-enhanced
 * mode (youtube-nocookie.com). YouTube's player API (www.youtube.com/iframe_api) tells us the position, the end and the
 * length, so lessons keep progress, resume and completion. The script loads once, only on pages that play a video.
 */

interface YTPlayer {
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  getVideoData?(): { title?: string };
  destroy(): void;
}
interface YTNamespace {
  Player: new (el: HTMLElement, opts: {
    host?: string; videoId: string; width?: string; height?: string;
    playerVars?: Record<string, string | number>;
    events?: { onReady?: (e: { target: YTPlayer }) => void; onStateChange?: (e: { data: number; target: YTPlayer }) => void; onError?: (e: { data: number }) => void };
  }) => YTPlayer;
}
declare global {
  interface Window { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void }
}

const PLAYING = 1;
const ENDED = 0;
let api: Promise<YTNamespace> | null = null;

function loadApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  api ??= new Promise<YTNamespace>((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { previous?.(); resolve(window.YT!); };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.async = true;
    s.onerror = () => { api = null; reject(new Error("YouTube could not be reached. Check your connection and try again.")); };
    document.head.appendChild(s);
  });
  return api;
}

/** YouTube's error codes in plain words. */
const ERRORS: Record<number, string> = {
  2: "The video link is not valid.",
  5: "This video cannot play in this browser.",
  100: "This video was removed, or it is private. On YouTube, set it to Unlisted.",
  101: "The video's owner does not allow it to play on other websites. Turn on “Allow embedding” in YouTube Studio.",
  150: "The video's owner does not allow it to play on other websites. Turn on “Allow embedding” in YouTube Studio.",
  153: "YouTube refused to play the video here. Reload the page and try again.",
};

export function YouTubePlayer({ videoId, title, startSec = 0, autoplay = false, onReady, onProgress, onEnded, onError, className }: {
  videoId: string;
  /** Names the player frame for screen readers. */
  title: string;
  startSec?: number;
  autoplay?: boolean;
  /** The length in seconds (0 for a live stream) and YouTube's title of the video. */
  onReady?: (info: { durationSec: number; videoTitle: string }) => void;
  onProgress?: (positionSec: number) => void;
  onEnded?: () => void;
  onError?: (message: string) => void;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  // The latest callbacks, without recreating the player when a parent re-renders.
  const cb = useRef({ onReady, onProgress, onEnded, onError });
  useEffect(() => { cb.current = { onReady, onProgress, onEnded, onError }; });

  useEffect(() => {
    let player: YTPlayer | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    let cancelled = false;
    const el = document.createElement("div");
    host.current?.appendChild(el);
    loadApi().then((YT) => {
      if (cancelled) return;
      player = new YT.Player(el, {
        host: "https://www.youtube-nocookie.com",
        videoId,
        width: "100%",
        height: "100%",
        playerVars: { rel: 0, playsinline: 1, start: Math.floor(startSec), autoplay: autoplay ? 1 : 0, origin: window.location.origin },
        events: {
          onReady: (e) => {
            const iframe = host.current?.querySelector("iframe");
            if (iframe) iframe.title = title;
            cb.current.onReady?.({ durationSec: Math.round(e.target.getDuration() || 0), videoTitle: e.target.getVideoData?.()?.title ?? "" });
          },
          onStateChange: (e) => {
            clearInterval(timer);
            if (e.data === PLAYING) timer = setInterval(() => cb.current.onProgress?.(e.target.getCurrentTime()), 1000);
            if (e.data === ENDED) { cb.current.onProgress?.(e.target.getDuration()); cb.current.onEnded?.(); }
          },
          onError: (e) => cb.current.onError?.(ERRORS[e.data] ?? "The video could not be played."),
        },
      });
    }, (err: Error) => cb.current.onError?.(err.message));
    return () => {
      cancelled = true;
      clearInterval(timer);
      try { player?.destroy(); } catch { /* already gone */ }
      el.remove();
    };
  }, [videoId, startSec, autoplay, title]);

  return <div ref={host} className={`aspect-video w-full overflow-hidden rounded-lg bg-black [&_iframe]:size-full ${className ?? ""}`} />;
}

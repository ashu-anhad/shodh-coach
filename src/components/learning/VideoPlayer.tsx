"use client";

import { type ReactNode, useEffect, useState } from "react";

import { Icon } from "~/components/layout/Icon";
import { API_MODE } from "~/lib/api/mode";
import { lessonVideoId, recordingVideoId, streamVideoId } from "~/lib/api/video";
import { MockVideo } from "./MockVideo";
import { YouTubePlayer } from "./YouTubePlayer";

type Source = { kind: "lesson" | "session" | "stream"; id: string };

/**
 * A lesson video, a live stream or a session recording on YouTube. A cover with a Play button is shown first; only when the
 * viewer presses Play does the browser ask the server for the video (after its access check), so a lesson that is never
 * played never sends its video id. Then YouTube's own player plays it.
 *
 * Demo mode: a lesson the studio gave a YouTube link (`demoId`) plays it; otherwise the stand-in player is shown.
 */
export function VideoPlayer({ source, title, durationSec, hue, startSec = 0, onProgress, onEnded, onDuration, className, fallback, autoLoad = false, demoId }: {
  source: Source; title: string; durationSec: number; hue?: number; startSec?: number;
  onProgress?: (positionSec: number) => void; onEnded?: () => void;
  /** The real length, once YouTube knows it. */
  onDuration?: (sec: number) => void;
  className?: string;
  /** Shown instead of an error when there is no video yet (for example the course cover on a course page). */
  fallback?: ReactNode;
  /** Load at once instead of waiting for Play (for a preview the visitor has just asked for). */
  autoLoad?: boolean;
  demoId?: string;
}) {
  const key = `${source.kind}:${source.id}`;
  const [state, setState] = useState<{ key: string; status: "idle" | "loading" | "ready" | "error"; id?: string; error?: string; code?: string; play?: boolean }>({ key, status: "idle" });
  const current = state.key === key ? state : { key, status: "idle" as const };

  const load = (play: boolean) => {
    setState({ key, status: "loading", play });
    const get = source.kind === "lesson" ? lessonVideoId : source.kind === "session" ? recordingVideoId : streamVideoId;
    get(source.id).then(
      (id) => setState({ key, status: "ready", id, play }),
      (e: Error & { code?: string }) => setState({ key, status: "error", error: e.message, code: e.code }),
    );
  };
  // A preview the visitor has just asked for loads at once (after this render, not during it).
  const idle = current.status === "idle";
  useEffect(() => {
    if (!autoLoad || !API_MODE || !idle) return;
    const t = setTimeout(() => load(false), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `load` is recreated each render; the key identifies the video
  }, [key, autoLoad, idle]);

  if (!API_MODE) {
    if (demoId) return <YouTubePlayer className={className} videoId={demoId} title={title} startSec={startSec} onProgress={onProgress} onEnded={onEnded} onReady={(i) => i.durationSec && onDuration?.(i.durationSec)} />;
    return <MockVideo title={title} durationSec={durationSec} hue={hue} startSec={startSec} onProgress={onProgress} onEnded={onEnded} className={className} />;
  }
  if (current.status === "ready" && current.id) {
    return (
      <YouTubePlayer className={className} videoId={current.id} title={title} startSec={startSec} autoplay={current.play}
        onProgress={onProgress} onEnded={onEnded} onReady={(i) => i.durationSec && onDuration?.(i.durationSec)}
        onError={(message) => setState({ key, status: "error", error: message })} />
    );
  }
  if (current.status === "error") {
    if (current.code === "no_video" && fallback) return <>{fallback}</>;
    return <div role="alert" className={`flex aspect-video items-center justify-center rounded-lg bg-neutral-100 p-4 text-center text-sm text-muted ${className ?? ""}`}>{current.error ?? "The video is not available."}</div>;
  }
  const h = hue ?? 200;
  return (
    <div className={className}>
      <button type="button" onClick={() => load(true)} disabled={current.status === "loading"}
        className="group relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg text-white"
        style={{ background: `radial-gradient(120% 90% at 100% 0%, hsl(${h} 60% 46% / 0.85), transparent 60%), linear-gradient(145deg, hsl(${h} 55% 18%), hsl(${(h + 28) % 360} 48% 32%))` }}>
        <span className="flex size-16 items-center justify-center rounded-full bg-white/90 text-neutral-900 shadow-lg transition-transform group-hover:scale-105 group-disabled:opacity-70">
          {current.status === "loading" ? <span className="size-6 animate-spin rounded-full border-2 border-neutral-400 border-t-transparent motion-reduce:animate-none" /> : <Icon name="play" className="size-7 translate-x-0.5" />}
        </span>
        <span className="absolute bottom-3 left-4 right-4 truncate text-left font-medium drop-shadow">{title}</span>
        <span className="sr-only">{current.status === "loading" ? "Loading the video" : `Play ${title}`}</span>
      </button>
    </div>
  );
}

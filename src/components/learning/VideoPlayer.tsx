"use client";

import dynamic from "next/dynamic";
import { type ReactNode, useEffect, useState } from "react";

import { API_MODE } from "~/lib/api/mode";
import { isMockPlayback, lessonPlayback, recordingPlayback, type Playback } from "~/lib/api/video";
import { MockVideo } from "./MockVideo";

// Mux Player is loaded only in the browser and only when a real video plays, so other pages do not carry it.
const MuxPlayer = dynamic(() => import("@mux/mux-player-react"), { ssr: false, loading: () => <div className="aspect-video animate-pulse rounded-lg bg-neutral-900" aria-hidden="true" /> });

type Source = { kind: "lesson" | "session"; id: string };

/**
 * The real video for a lesson or a session recording (API mode): the server checks access and hands out a short-lived
 * signed token, and Mux Player plays it with its own accessible controls, captions and speeds. Without Mux (development),
 * and in the demo, the stand-in player is shown instead.
 */
export function VideoPlayer({ source, title, durationSec, hue, startSec = 0, onProgress, onEnded, className, fallback }: {
  source: Source; title: string; durationSec: number; hue?: number; startSec?: number;
  onProgress?: (positionSec: number) => void; onEnded?: () => void; className?: string;
  /** Shown instead of an error when no video has been uploaded yet (for example the course cover on a course page). */
  fallback?: ReactNode;
}) {
  const [state, setState] = useState<{ key: string; playback?: Playback; error?: string; code?: string } | null>(null);
  const key = `${source.kind}:${source.id}`;
  useEffect(() => {
    if (!API_MODE) return;
    let live = true;
    (source.kind === "lesson" ? lessonPlayback(source.id) : recordingPlayback(source.id)).then(
      (playback) => live && setState({ key, playback }),
      (e: Error & { code?: string }) => live && setState({ key, error: e.message, code: e.code }),
    );
    return () => void (live = false);
  }, [key, source.kind, source.id]);

  if (!API_MODE) return <MockVideo title={title} durationSec={durationSec} hue={hue} startSec={startSec} onProgress={onProgress} onEnded={onEnded} className={className} />;
  const current = state?.key === key ? state : null;
  if (!current) return <div role="status" className="flex aspect-video items-center justify-center rounded-lg bg-neutral-900 text-sm text-white/80">Loading the video…</div>;
  if (current.code === "no_video" && fallback) return <>{fallback}</>;
  if (current.error || !current.playback) return <div role="alert" className="flex aspect-video items-center justify-center rounded-lg bg-neutral-100 p-4 text-center text-sm text-muted">{current.error ?? "The video is not available."}</div>;
  const p = current.playback;
  if (isMockPlayback(p)) return <MockVideo title={title} durationSec={p.durationSec ?? durationSec} hue={hue} startSec={startSec} onProgress={onProgress} onEnded={onEnded} className={className} />;
  return (
    <div className={className}>
      <MuxPlayer
        playbackId={p.playbackId}
        tokens={{ playback: p.token }}
        startTime={startSec}
        title={title}
        metadata={{ video_title: title }}
        accentColor="#0b4f5c"
        streamType="on-demand"
        style={{ aspectRatio: "16 / 9", width: "100%", borderRadius: "0.5rem", overflow: "hidden" }}
        onTimeUpdate={(e) => onProgress?.((e.target as HTMLMediaElement).currentTime)}
        onEnded={() => onEnded?.()}
      />
    </div>
  );
}

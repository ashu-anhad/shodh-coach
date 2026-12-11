"use client";

import { useEffect, useId, useRef, useState } from "react";

import { Icon } from "~/components/layout/Icon";
import { cn } from "~/lib/cn";

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

/**
 * Stand-in player for the demo (no real video). A timer plays through `durationSec`; the controls (play, seek, speed,
 * captions) behave like the real player so the lesson page can be built and tested without video.
 */
export function MockVideo({
  title,
  durationSec,
  hue = 200,
  startSec = 0,
  onProgress,
  onEnded,
  className,
}: {
  title: string;
  durationSec: number;
  hue?: number;
  startSec?: number;
  onProgress?: (positionSec: number) => void;
  onEnded?: () => void;
  className?: string;
}) {
  const [pos, setPos] = useState(startSec);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [captions, setCaptions] = useState(false);
  const id = useId();
  const progressRef = useRef(onProgress);
  const endedRef = useRef(onEnded);
  useEffect(() => {
    progressRef.current = onProgress;
    endedRef.current = onEnded;
  });

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setPos((p) => {
        const next = Math.min(durationSec, p + speed);
        progressRef.current?.(next);
        if (next >= durationSec) {
          setPlaying(false);
          endedRef.current?.();
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [playing, speed, durationSec]);

  const seek = (sec: number) => {
    const next = Math.max(0, Math.min(durationSec, sec));
    setPos(next);
    progressRef.current?.(next);
  };

  return (
    <div
      className={cn("overflow-hidden rounded-lg bg-neutral-900 text-white", className)}
      role="group"
      aria-label={`Video player: ${title}`}
      aria-keyshortcuts="Space ArrowLeft ArrowRight C"
      tabIndex={0}
      onKeyDown={(e) => {
        // Shortcuts apply when the player itself has focus; sliders and menus keep their own keys.
        if (e.target !== e.currentTarget) return;
        if (e.key === " " || e.key === "k") setPlaying((p) => !p);
        else if (e.key === "ArrowLeft") seek(pos - 10);
        else if (e.key === "ArrowRight") seek(pos + 10);
        else if (e.key === "c") setCaptions((c) => !c);
        else if (e.key === ">") setSpeed((v) => SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(v) + 1)]);
        else if (e.key === "<") setSpeed((v) => SPEEDS[Math.max(0, SPEEDS.indexOf(v) - 1)]);
        else return;
        e.preventDefault();
      }}
    >
      <div className="relative flex aspect-video items-center justify-center" style={{ background: `linear-gradient(135deg, hsl(${hue} 45% 18%), hsl(${(hue + 40) % 360} 50% 28%))` }}>
        <p className="absolute top-3 left-3 max-w-[80%] text-sm font-medium opacity-80">{title}</p>
        <button type="button" onClick={() => setPlaying((p) => !p)} className="inline-flex size-16 items-center justify-center rounded-full bg-white/90 text-neutral-900 hover:bg-white" aria-label={playing ? "Pause" : "Play"}>
          {playing ? <span aria-hidden="true" className="text-2xl leading-none font-bold">❚❚</span> : <Icon name="play" className="size-8" />}
        </button>
        {captions && <p className="absolute right-4 bottom-3 left-4 rounded bg-black/70 px-3 py-1 text-center text-sm">Sample caption: the narration of this lesson appears here.</p>}
      </div>
      <div className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
        <label htmlFor={`${id}-seek`} className="sr-only">Seek</label>
        <input id={`${id}-seek`} type="range" min={0} max={durationSec} value={Math.floor(pos)} onChange={(e) => seek(Number(e.target.value))} className="min-w-40 flex-1" aria-valuetext={`${mmss(pos)} of ${mmss(durationSec)}`} />
        <span className="tabular-nums" aria-hidden="true">{mmss(pos)} / {mmss(durationSec)}</span>
        <button type="button" onClick={() => seek(pos - 10)} className="min-h-tap rounded px-2 hover:bg-white/10">Back 10 s</button>
        <label className="flex items-center gap-1">
          <span className="sr-only">Playback speed</span>
          <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="min-h-tap rounded bg-neutral-800 px-2">
            {SPEEDS.map((s) => <option key={s} value={s}>{s}x</option>)}
          </select>
        </label>
        <button type="button" aria-pressed={captions} onClick={() => setCaptions((c) => !c)} className={cn("min-h-tap rounded px-2 hover:bg-white/10", captions && "bg-white/20")}>Captions</button>
      </div>
      <p className="px-3 pb-2 text-xs opacity-70">Shortcuts when the player is focused: Space play or pause, left and right arrows skip 10 seconds, C captions, &lt; and &gt; speed.</p>
    </div>
  );
}

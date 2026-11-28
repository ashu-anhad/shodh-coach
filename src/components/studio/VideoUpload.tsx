"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "~/components/ui/Button";
import { API_MODE } from "~/lib/api/mode";
import { removeVideo, uploadVideo, videoStatus, type VideoOwner, type VideoState } from "~/lib/api/video";
import { errorMessage } from "~/lib/services/base";

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;

/** Prototype: a pretend upload that only keeps the file name. */
function DemoVideoUpload({ name, onDone, label }: { name?: string; onDone: (name: string) => void; label: string }) {
  const [file, setFile] = useState("");
  const [pct, setPct] = useState(0);
  useEffect(() => {
    if (!file || pct >= 100) return;
    const t = setTimeout(() => setPct((p) => Math.min(100, p + 10)), 200);
    return () => clearTimeout(t);
  }, [file, pct]);
  const reported = useRef("");
  const onDoneRef = useRef(onDone);
  useEffect(() => { onDoneRef.current = onDone; });
  useEffect(() => {
    if (file && pct >= 100 && reported.current !== file) {
      reported.current = file; // report each upload once, or the parent's state change would re-run this
      onDoneRef.current(file);
    }
  }, [file, pct]);
  return (
    <div>
      <label htmlFor="video-file" className="block font-medium">{label}</label>
      <input id="video-file" type="file" accept="video/*" className="mt-1 block min-h-tap" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setFile(f.name); setPct(0); } }} />
      {file && pct < 100 && <div className="mt-2" role="progressbar" aria-label={`Uploading ${file}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><div className="h-2 overflow-hidden rounded bg-neutral-200"><div className="h-full bg-accent transition-all" style={{ width: `${pct}%` }} /></div><p className="text-sm text-muted">Uploading {file}… {pct}%</p></div>}
      {name && (!file || pct >= 100) && <p className="mt-1 text-sm text-success" role="status">Uploaded: {name}</p>}
      {!name && !file && <p className="mt-1 text-sm text-muted">No video yet. The prototype keeps only the file name; Mux handles the real upload and processing.</p>}
    </div>
  );
}

/**
 * Uploads a lesson video or a session recording to Mux (API mode): the file goes straight from the browser to Mux with a
 * one-time URL, then the status is checked every few seconds until Mux has processed it.
 */
function MuxVideoUpload({ owner, onDone, label }: { owner: VideoOwner; onDone?: (name: string) => void; label: string }) {
  const [state, setState] = useState<VideoState | null>(null);
  const [problem, setProblem] = useState("");
  const [pct, setPct] = useState<number | null>(null);
  const onDoneRef = useRef(onDone);
  useEffect(() => { onDoneRef.current = onDone; });
  const key = `${owner.type}:${owner.id}`;

  // The current state, and again every 4 seconds while Mux is still working on it.
  const [tick, setTick] = useState(0);
  const busy = state?.status === "waiting" || state?.status === "processing";
  useEffect(() => {
    let live = true;
    videoStatus(owner).then(
      (s) => { if (!live) return; setState(s); setProblem(""); if (s.status === "ready" && s.fileName) onDoneRef.current?.(s.fileName); },
      (e) => live && setProblem(errorMessage(e)),
    );
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `owner` is identified by `key`
  }, [key, tick]);
  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(() => setTick((x) => x + 1), 4000);
    return () => clearTimeout(t);
  }, [busy, tick]);

  const choose = async (file: File) => {
    setProblem("");
    setPct(0);
    try {
      await uploadVideo(owner, file, setPct);
      setTick((x) => x + 1);
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setPct(null);
    }
  };

  const id = `video-file-${key.replace(/\W/g, "-")}`;
  return (
    <div>
      <label htmlFor={id} className="block font-medium">{label}</label>
      <input id={id} type="file" accept="video/*" disabled={pct !== null} className="mt-1 block min-h-tap" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void choose(f); }} />
      {pct !== null && <div className="mt-2" role="progressbar" aria-label="Uploading the video" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><div className="h-2 overflow-hidden rounded bg-neutral-200"><div className="h-full bg-accent transition-all" style={{ width: `${pct}%` }} /></div><p className="text-sm text-muted">Uploading… {pct}%. Keep this page open until it finishes.</p></div>}
      {problem && <p role="alert" className="mt-1 text-sm text-danger">{problem}</p>}
      <p role="status" className="mt-1 text-sm">
        {state?.status === "none" && <span className="text-muted">No video yet. Large files are fine: they go straight to the video service.</span>}
        {state?.status === "waiting" && pct === null && <span className="text-muted">Waiting for the video service to receive {state.fileName}…</span>}
        {state?.status === "processing" && <span className="text-muted">Processing {state.fileName}. This takes a few minutes; you can leave this page.</span>}
        {state?.status === "ready" && <span className="text-success">Ready: {state.fileName}{state.durationSec ? ` (${mmss(state.durationSec)})` : ""}</span>}
        {state?.status === "errored" && <span className="text-danger">The video could not be processed{state.error ? `: ${state.error}` : ""}. Try another file.</span>}
      </p>
      {state && state.status !== "none" && pct === null && <Button type="button" size="sm" variant="ghost" className="mt-1" onClick={async () => { try { await removeVideo(owner); setState({ status: "none" }); } catch (e) { setProblem(errorMessage(e)); } }}>Remove the video</Button>}
    </div>
  );
}

export function VideoUpload({ owner, name, onDone, label = "Video file" }: { owner: VideoOwner; name?: string; onDone?: (name: string) => void; label?: string }) {
  return API_MODE ? <MuxVideoUpload key={`${owner.type}:${owner.id}`} owner={owner} onDone={onDone} label={label} /> : <DemoVideoUpload name={name} onDone={onDone ?? (() => {})} label={label} />;
}

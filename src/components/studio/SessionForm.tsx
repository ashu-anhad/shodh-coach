"use client";

import { useState } from "react";

import { Button } from "~/components/ui/Button";
import { Input, Select, Textarea } from "~/components/ui/fields";
import { useAppState } from "~/lib/hooks";
import { SESSION_TYPE_LABEL } from "~/lib/selectors";
import { errorMessage } from "~/lib/services/base";
import { saveSession } from "~/lib/services/studio";
import { toast } from "~/lib/toast";
import { parseYouTubeId, youTubeWatchUrl } from "~/lib/youtube";
import type { LiveSession, SessionType } from "~/lib/types";

const toLocal = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 16);
const fromLocal = (s: string) => (s ? new Date(`${s}:00+05:30`).toISOString() : "");

/** Create or edit a live session (FR-INS-12). Times are entered in IST. */
export function SessionForm({ session, onDone }: { session?: LiveSession; onDone: (id: string) => void }) {
  const app = useAppState((s) => s);
  const [v, setV] = useState({
    title: session?.title ?? "", description: session?.description ?? "", type: (session?.type ?? "webinar") as SessionType, start: session ? toLocal(session.startsAt) : "",
    duration: String(session?.durationMin ?? 60), capacity: session?.capacity ? String(session.capacity) : "", access: session?.access ?? "public", courseId: session?.courseId ?? "",
    price: session?.pricePaise ? String(session.pricePaise / 100) : "", stageId: session?.stageId !== undefined ? String(session.stageId) : "", joinUrl: session?.joinUrl ?? "",
    youtube: session?.youtubeId ? youTubeWatchUrl(session.youtubeId) : "",
  });
  const youtubeId = parseYouTubeId(v.youtube);
  const youtubeBad = v.youtube.trim() !== "" && !youtubeId;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((x) => ({ ...x, [k]: val }));

  return (
    <form noValidate className="grid gap-3" onSubmit={async (e) => {
      e.preventDefault();
      if (youtubeBad) { setError("The YouTube Live link is not a YouTube video link."); return; }
      setBusy(true);
      setError("");
      try {
        const id = await saveSession({
          id: session?.id, title: v.title, description: v.description, type: v.type, startsAt: fromLocal(v.start), durationMin: Number(v.duration), capacity: v.capacity ? Number(v.capacity) : undefined,
          access: v.access, courseId: v.courseId || undefined, stageId: v.stageId === "" ? undefined : Number(v.stageId), pricePaise: v.price ? Math.round(Number(v.price) * 100) : undefined,
          ...(v.joinUrl || session?.joinUrl ? { joinUrl: v.joinUrl } : {}),
          ...(youtubeId || session?.youtubeId ? { youtubeId: youtubeId ?? "" } : {}),
        });
        toast.success(session ? "Session updated" : "Session created");
        onDone(id);
      } catch (err) { setError(errorMessage(err)); setBusy(false); }
    }}>
      {error && <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
      <Input label="Title" value={v.title} onChange={(e) => set("title", e.target.value)} />
      <Textarea label="Description" rows={3} value={v.description} onChange={(e) => set("description", e.target.value)} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Type" value={v.type} onChange={(e) => set("type", e.target.value as SessionType)} options={Object.entries(SESSION_TYPE_LABEL).map(([value, label]) => ({ value, label }))} />
        <Input label="Starts (IST)" type="datetime-local" value={v.start} onChange={(e) => set("start", e.target.value)} />
        <Input label="Length (minutes)" inputMode="numeric" value={v.duration} onChange={(e) => set("duration", e.target.value)} />
        <Input label="Seats (empty for unlimited)" inputMode="numeric" value={v.capacity} onChange={(e) => set("capacity", e.target.value)} />
        <Select label="Who can join" value={v.access} onChange={(e) => set("access", e.target.value as typeof v.access)} options={[{ value: "public", label: "Everyone, free" }, { value: "registered", label: "Logged-in learners" }, { value: "course", label: "Learners of a course" }, { value: "paid", label: "Paid ticket" }]} />
        <Select label="PhD stage (optional)" value={v.stageId} onChange={(e) => set("stageId", e.target.value)} placeholder="None" options={app.stages.map((s) => ({ value: String(s.id), label: s.title }))} />
      </div>
      {v.access === "course" && <Select label="Course" value={v.courseId} onChange={(e) => set("courseId", e.target.value)} placeholder="Choose" options={app.courses.filter((c) => c.status === "published").map((c) => ({ value: c.id, label: c.title }))} />}
      {v.access === "paid" && <Input label="Ticket price (₹, including GST)" inputMode="decimal" value={v.price} onChange={(e) => set("price", e.target.value)} />}
      <Input label="YouTube Live link" placeholder="https://youtube.com/live/…"
        hint={<>In YouTube Studio, choose <strong>Create → Go live</strong>, schedule the stream as <strong>Unlisted</strong>, and paste its link. Registered people watch it on the session page from 30 minutes before the start; afterwards the same video is the recording.</>}
        error={youtubeBad ? "That is not a YouTube video link." : undefined} value={v.youtube} onChange={(e) => set("youtube", e.target.value)} />
      <Input label="Meeting link (optional)" hint="Paste the Zoom or Google Meet link (https). Registered people see it 15 minutes before the start." type="url" inputMode="url" value={v.joinUrl} onChange={(e) => set("joinUrl", e.target.value)} />
      <Button type="submit" loading={busy} className="self-start">{session ? "Save changes" : "Create session"}</Button>
    </form>
  );
}

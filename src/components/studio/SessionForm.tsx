"use client";

import { useState } from "react";

import type { IconName } from "~/components/layout/Icon";
import { Button } from "~/components/ui/Button";
import { Input, Select, Textarea } from "~/components/ui/fields";
import { ChoiceCards, ChoicePills, DialogActions, FormSection } from "~/components/ui/FormParts";
import { useAppState } from "~/lib/hooks";
import { SESSION_TYPE_LABEL } from "~/lib/selectors";
import { errorMessage } from "~/lib/services/base";
import { saveSession } from "~/lib/services/studio";
import { toast } from "~/lib/toast";
import type { LiveSession, SessionType } from "~/lib/types";
import { parseYouTubeId, youTubeWatchUrl } from "~/lib/youtube";

const toLocal = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 16);
const fromLocal = (s: string) => (s ? new Date(`${s}:00+05:30`).toISOString() : "");

const TYPE_ICON: Record<SessionType, IconName> = {
  live_class: "video", workshop: "edit", webinar: "users", office_hours: "clock", clinic: "help", guest_talk: "user", writing: "file",
};
const ACCESS: { value: LiveSession["access"]; label: string; hint: string; icon: IconName }[] = [
  { value: "public", label: "Everyone, free", hint: "Anyone can register, even without an account", icon: "users" },
  { value: "registered", label: "Logged-in learners", hint: "Free for anyone with a ShodhCoach account", icon: "user" },
  { value: "course", label: "A course's learners", hint: "Only people enrolled in one course", icon: "book" },
  { value: "paid", label: "Paid ticket", hint: "People buy a ticket to join", icon: "ticket" },
];
const LENGTHS = [30, 60, 90, 120];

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
    <form noValidate className="grid gap-4" onSubmit={async (e) => {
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
      {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}

      <FormSection icon="edit" tone="teal" title="What" hint="The name and kind of session learners will see">
        <Input label="Title" placeholder="e.g. Literature review clinic" value={v.title} onChange={(e) => set("title", e.target.value)} />
        <ChoiceCards legend="Type" name="session-type" columns={3} value={v.type} onChange={(t) => set("type", t)}
          options={(Object.entries(SESSION_TYPE_LABEL) as [SessionType, string][]).map(([value, label]) => ({ value, label, icon: TYPE_ICON[value] ?? "video" }))} />
        <Textarea label="Description" rows={3} placeholder="What you will cover, and who it is for" value={v.description} onChange={(e) => set("description", e.target.value)} />
        <Select label="PhD stage (optional)" value={v.stageId} onChange={(e) => set("stageId", e.target.value)} placeholder="Any stage" options={app.stages.map((s) => ({ value: String(s.id), label: `${s.id}. ${s.title}` }))} />
      </FormSection>

      <FormSection icon="calendar" tone="marigold" title="When" hint="Times are in IST">
        <Input label="Starts (IST)" type="datetime-local" value={v.start} onChange={(e) => set("start", e.target.value)} />
        <ChoicePills legend="Length" name="session-length" value={v.duration} onChange={(d) => set("duration", d)} options={LENGTHS.map((m) => ({ value: String(m), label: `${m} min` }))}>
          <div className="w-36"><Input label="Other length (minutes)" hideLabel placeholder="Other (min)" inputMode="numeric" value={LENGTHS.includes(Number(v.duration)) ? "" : v.duration} onChange={(e) => set("duration", e.target.value)} /></div>
        </ChoicePills>
      </FormSection>

      <FormSection icon="users" tone="rose" title="Who can join">
        <ChoiceCards legend="Who can join" hideLegend name="session-access" value={v.access} onChange={(a) => set("access", a)} options={ACCESS} />
        {v.access === "course" && <Select label="Course" value={v.courseId} onChange={(e) => set("courseId", e.target.value)} placeholder="Choose a course" options={app.courses.filter((c) => c.status === "published").map((c) => ({ value: c.id, label: c.title }))} />}
        <div className="grid gap-4 sm:grid-cols-2">
          {v.access === "paid" && <Input label="Ticket price (₹, including GST)" inputMode="decimal" value={v.price} onChange={(e) => set("price", e.target.value)} />}
          <Input label="Seats" hint="Leave empty for unlimited" inputMode="numeric" value={v.capacity} onChange={(e) => set("capacity", e.target.value)} />
        </div>
      </FormSection>

      <FormSection icon="video" tone="teal" title="Streaming" hint="Where learners watch">
        <Input label="YouTube Live link" placeholder="https://youtube.com/live/…"
          hint={<>In YouTube Studio choose <strong>Create → Go live</strong>, schedule it as <strong>Unlisted</strong> and paste the link. Registered people watch here from 30 minutes before the start; afterwards the same video is the recording.</>}
          error={youtubeBad ? "That is not a YouTube video link." : undefined} value={v.youtube} onChange={(e) => set("youtube", e.target.value)} />
        <Input label="Meeting link (optional)" hint="A Zoom or Google Meet link (https). Registered people see it 15 minutes before the start." type="url" inputMode="url" value={v.joinUrl} onChange={(e) => set("joinUrl", e.target.value)} />
      </FormSection>

      <DialogActions note={session ? "Registered people are emailed if the time changes." : "You can edit everything later."}>
        <Button type="submit" loading={busy}>{session ? "Save changes" : "Create session"}</Button>
      </DialogActions>
    </form>
  );
}

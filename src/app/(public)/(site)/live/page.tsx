"use client";

import { useMemo, useState } from "react";

import { SessionCard } from "~/components/catalogue/Cards";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { EmptyState } from "~/components/ui/EmptyState";
import { Select } from "~/components/ui/fields";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { SESSION_TYPE_LABEL } from "~/lib/selectors";

export default function LivePage() {
  const { user } = useCurrentUser();
  const sessions = useAppState((s) => s.sessions);
  const users = useAppState((s) => s.users);
  const stages = useAppState((s) => s.stages);
  const registrations = useAppState((s) => s.registrations);
  const [type, setType] = useState("");
  const [stage, setStage] = useState("");
  const [view, setView] = useState<"upcoming" | "past">("upcoming");

  const list = useMemo(() => {
    const upcoming = view === "upcoming";
    return sessions
      .filter((s) => (upcoming ? s.status === "scheduled" || s.status === "live" : s.status === "ended"))
      .filter((s) => (!type || s.type === type) && (!stage || s.stageId === Number(stage)))
      .sort((a, b) => (upcoming ? a.startsAt.localeCompare(b.startsAt) : b.startsAt.localeCompare(a.startsAt)));
  }, [sessions, type, stage, view]);

  const hostsOf = (ids: string[]) => ids.map((id) => users.find((u) => u.id === id)?.fullName).filter(Boolean).join(", ");
  const isRegistered = (sessionId: string) => !!user && registrations.some((r) => r.sessionId === sessionId && r.userId === user.id && r.status !== "cancelled");

  return (
    <>
      <PageTitle>Live sessions</PageTitle>
      <PageHeader title="Live sessions" description="Webinars, workshops, clinics and writing sessions. Times are shown in IST." />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div role="group" aria-label="When" className="flex gap-2">
          {(["upcoming", "past"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`min-h-tap rounded-md border px-4 text-sm font-medium ${view === v ? "border-accent bg-accent text-accent-fg" : "border-neutral-300 bg-white"}`}>
              {v === "upcoming" ? "Upcoming" : "Past (recordings)"}
            </button>
          ))}
        </div>
        <Select label="Type" value={type} onChange={(e) => setType(e.target.value)} placeholder="All types" options={Object.entries(SESSION_TYPE_LABEL).map(([value, label]) => ({ value, label }))} />
        <Select label="PhD stage" value={stage} onChange={(e) => setStage(e.target.value)} placeholder="All stages" options={stages.map((s) => ({ value: String(s.id), label: s.title }))} />
      </div>
      {list.length === 0 ? (
        <EmptyState title={view === "upcoming" ? "No upcoming sessions match" : "No past sessions match"} description="Try another type or stage." />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((s) => <li key={s.id} className="flex"><div className="flex w-full"><SessionCard session={s} hosts={hostsOf(s.hostIds)} registered={isRegistered(s.id)} /></div></li>)}
        </ul>
      )}
    </>
  );
}

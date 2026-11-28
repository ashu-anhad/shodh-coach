"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";

import { Icon } from "~/components/layout/Icon";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { Badge } from "~/components/ui/Card";
import { EmptyState } from "~/components/ui/EmptyState";
import { Select } from "~/components/ui/fields";
import { DISCIPLINES } from "~/data/taxonomy";
import { downloadText } from "~/lib/calendar";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { membershipOf } from "~/lib/selectors";
import { downloadResource } from "~/lib/services/resources";
import { toast } from "~/lib/toast";
import type { ResourceItem } from "~/lib/types";

const KINDS = { template: "Template", checklist: "Checklist", guide: "Guide", dataset: "Dataset", syntax: "Syntax file" } as const;
const ACCESS_LABEL = { free: "Free", registered: "Free with an account", member: "Members", course: "Course learners" } as const;

function Resources() {
  const params = useSearchParams();
  const { user } = useCurrentUser();
  const resources = useAppState((s) => s.resources);
  const stages = useAppState((s) => s.stages);
  const enrolments = useAppState((s) => s.enrolments);
  const subscriptions = useAppState((s) => s.subscriptions);
  const [stage, setStage] = useState(params.get("stage") ?? "");
  const [kind, setKind] = useState("");
  const [discipline, setDiscipline] = useState("");

  const list = useMemo(
    () => resources.filter((r) => (!stage || r.stageId === Number(stage)) && (!kind || r.kind === kind) && (!discipline || r.discipline === discipline)),
    [resources, stage, kind, discipline],
  );

  const canDownload = (r: ResourceItem) =>
    r.access === "free" || (r.access === "registered" && !!user) || (r.access === "member" && !!membershipOf(subscriptions, user?.id)) ||
    (r.access === "course" && !!user && enrolments.some((e) => e.userId === user.id && e.courseId === r.courseId && e.status === "active"));

  const download = async (r: ResourceItem) => {
    const file = await downloadResource(r);
    downloadText(file.filename, file.text);
    toast.success("Download started");
  };

  return (
    <>
      <PageTitle>Resources</PageTitle>
      <PageHeader title="Resources" description="Templates, checklists, guides and datasets for every stage." />
      <div className="mb-6 flex flex-wrap gap-3">
        <Select label="PhD stage" value={stage} onChange={(e) => setStage(e.target.value)} placeholder="All stages" options={stages.map((s) => ({ value: String(s.id), label: s.title }))} />
        <Select label="Type" value={kind} onChange={(e) => setKind(e.target.value)} placeholder="All types" options={Object.entries(KINDS).map(([value, label]) => ({ value, label }))} />
        <Select label="Discipline" value={discipline} onChange={(e) => setDiscipline(e.target.value)} placeholder="All disciplines" options={DISCIPLINES.map((d) => ({ value: d, label: d }))} />
      </div>
      {list.length === 0 ? <EmptyState title="No resources match" description="Try fewer filters." /> : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((r) => (
            <li key={r.id} className="flex flex-col rounded-lg border border-neutral-200 bg-white p-4">
              <div className="flex flex-wrap gap-2"><Badge>{KINDS[r.kind]}</Badge><Badge tone={r.access === "free" ? "success" : "warning"}>{ACCESS_LABEL[r.access]}</Badge></div>
              <h2 className="mt-2 font-display text-lg font-semibold">{r.title}</h2>
              <p className="mt-1 flex-1 text-sm text-muted">{r.description}</p>
              <p className="mt-2 text-xs text-muted">{r.format} · {r.sizeKb} KB · {r.downloads.toLocaleString("en-IN")} downloads</p>
              <div className="mt-3">
                {canDownload(r) ? (
                  <Button size="sm" onClick={() => void download(r)}><Icon name="download" className="size-4" /> Download<span className="sr-only">: {r.title}</span></Button>
                ) : !user && r.access !== "member" && r.access !== "course" ? (
                  <Button size="sm" variant="secondary" href="/login?next=/resources">Log in to download</Button>
                ) : r.access === "member" ? (
                  <Button size="sm" variant="secondary" href="/pricing">Members only: see plans</Button>
                ) : (
                  <Button size="sm" variant="secondary" href="/courses">Unlock with the course</Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function ResourcesPage() {
  return <Suspense fallback={null}><Resources /></Suspense>;
}

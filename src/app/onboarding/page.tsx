"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { Checkbox, Input, RadioGroup, Select } from "~/components/ui/fields";
import { CHALLENGES, DISCIPLINES, GOALS, STATUSES, TOOLS } from "~/data/taxonomy";
import { useAppState } from "~/lib/hooks";
import { completeOnboarding } from "~/lib/services/account";
import { errorMessage } from "~/lib/services/base";
import type { ScholarProfile } from "~/lib/types";

const STEPS = ["About you", "Your research", "Your needs", "Review"];

const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);

export default function OnboardingPage() {
  const router = useRouter();
  const stages = useAppState((s) => s.stages);
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [mobile, setMobile] = useState("");
  const [p, setP] = useState<ScholarProfile>({
    discipline: "", status: "", stageId: 1, mode: "full_time", institution: "", topic: "", methodology: "undecided", tools: [], challenges: [], goals: [],
  });
  const stage = stages.find((s) => s.id === p.stageId);

  const problem = (): string => {
    if (step === 0) {
      if (!p.discipline) return "Choose your discipline.";
      if (!p.status) return "Choose where you are in your PhD.";
      if (p.institution.trim().length < 2) return "Enter your institution.";
      if (mobile && mobile.replace(/\D/g, "").length < 10) return "Enter a 10-digit mobile number, or leave it empty.";
    }
    if (step === 2 && p.goals.length === 0) return "Choose at least one goal.";
    return "";
  };

  const next = () => {
    const msg = problem();
    setError(msg);
    if (!msg) setStep(step + 1);
  };

  const finish = async () => {
    setBusy(true);
    setError("");
    try {
      await completeOnboarding({ mobile: mobile || undefined, profile: { ...p, topic: p.topic?.trim() || undefined } });
      router.push("/dashboard");
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <>
      <PageTitle>Welcome to One Academy</PageTitle>
      <h1 className="text-2xl font-semibold">Tell us about your PhD</h1>
      <p className="mt-1 text-muted">Four short steps so we can show what helps at your stage. You can change everything later.</p>
      <p className="mt-4 text-sm font-medium" aria-live="polite">Step {step + 1} of {STEPS.length}: {STEPS[step]}</p>
      <div className="mt-2 h-2 overflow-hidden rounded bg-neutral-200" role="progressbar" aria-label="Onboarding progress" aria-valuemin={0} aria-valuemax={STEPS.length} aria-valuenow={step + 1}>
        <div className="h-full bg-accent transition-all" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
      </div>

      <form className="mt-6 grid gap-4" noValidate onSubmit={(e) => { e.preventDefault(); if (step < STEPS.length - 1) next(); else void finish(); }}>
        {error && <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}

        {step === 0 && (
          <>
            <Select label="Discipline" value={p.discipline} onChange={(e) => setP({ ...p, discipline: e.target.value })} placeholder="Choose" options={DISCIPLINES.map((d) => ({ value: d, label: d }))} />
            <Select label="Where are you in your PhD?" value={p.status} onChange={(e) => { const s = STATUSES.find((x) => x.value === e.target.value); setP({ ...p, status: e.target.value, stageId: s?.stageId ?? p.stageId }); }} placeholder="Choose" options={STATUSES.map((s) => ({ value: s.value, label: s.label }))} />
            <RadioGroup label="Mode" name="mode" value={p.mode} onChange={(v) => setP({ ...p, mode: v as ScholarProfile["mode"] })} options={[{ value: "full_time", label: "Full-time" }, { value: "part_time", label: "Part-time" }]} />
            <Input label="Institution" autoComplete="organization" value={p.institution} onChange={(e) => setP({ ...p, institution: e.target.value })} />
            <Input label="Mobile number (optional)" inputMode="numeric" autoComplete="tel-national" hint="Used for OTP login and session reminders." value={mobile} onChange={(e) => setMobile(e.target.value)} />
          </>
        )}

        {step === 1 && (
          <>
            <Input label="Research topic (optional)" hint="A working title is fine." value={p.topic ?? ""} onChange={(e) => setP({ ...p, topic: e.target.value })} />
            <RadioGroup label="Methodology" name="method" value={p.methodology} onChange={(v) => setP({ ...p, methodology: v as ScholarProfile["methodology"] })} options={[{ value: "quantitative", label: "Quantitative" }, { value: "qualitative", label: "Qualitative" }, { value: "mixed", label: "Mixed methods" }, { value: "undecided", label: "Not decided yet" }]} />
            <fieldset className="grid gap-2"><legend className="mb-1 font-medium">Tools you use or want to learn</legend>
              <div className="grid gap-1 sm:grid-cols-2">{TOOLS.map((t) => <Checkbox key={t} label={t} checked={p.tools.includes(t)} onChange={() => setP({ ...p, tools: toggle(p.tools, t) })} />)}</div></fieldset>
          </>
        )}

        {step === 2 && (
          <>
            <fieldset className="grid gap-2"><legend className="mb-1 font-medium">What is hardest right now?</legend>
              <div className="grid gap-1 sm:grid-cols-2">{CHALLENGES.map((c) => <Checkbox key={c} label={c} checked={p.challenges.includes(c)} onChange={() => setP({ ...p, challenges: toggle(p.challenges, c) })} />)}</div></fieldset>
            <fieldset className="grid gap-2"><legend className="mb-1 font-medium">What do you want to achieve?</legend>
              <div className="grid gap-1 sm:grid-cols-2">{GOALS.map((g) => <Checkbox key={g} label={g} checked={p.goals.includes(g)} onChange={() => setP({ ...p, goals: toggle(p.goals, g) })} />)}</div></fieldset>
          </>
        )}

        {step === 3 && (
          <div className="grid gap-3">
            <p className="rounded-md bg-accent-50 p-4">We will start you at <strong>Stage {stage?.id}: {stage?.title}</strong>. {stage?.summary}</p>
            <dl className="grid gap-1 text-sm sm:grid-cols-[10rem_1fr]">
              <dt className="font-medium">Discipline</dt><dd>{p.discipline}</dd>
              <dt className="font-medium">PhD status</dt><dd>{STATUSES.find((s) => s.value === p.status)?.label}</dd>
              <dt className="font-medium">Institution</dt><dd>{p.institution}</dd>
              <dt className="font-medium">Tools</dt><dd>{p.tools.join(", ") || "None chosen"}</dd>
              <dt className="font-medium">Goals</dt><dd>{p.goals.join(", ")}</dd>
            </dl>
          </div>
        )}

        <div className="mt-2 flex flex-wrap justify-between gap-2">
          <Button type="button" variant="ghost" disabled={step === 0} onClick={() => { setError(""); setStep(step - 1); }}>Back</Button>
          <Button type="submit" loading={busy}>{step === STEPS.length - 1 ? "Finish and go to My Learning" : "Next"}</Button>
        </div>
      </form>
    </>
  );
}

"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { FormField } from "~/components/ui/FormField";
import { Modal } from "~/components/ui/Modal";
import { Input, Select, Textarea } from "~/components/ui/fields";
import { Tabs } from "~/components/ui/Tabs";
import { site } from "~/config/site";
import { DISCIPLINES, STATUSES } from "~/data/taxonomy";
import { downloadText } from "~/lib/calendar";
import { formatDateTime } from "~/lib/format";
import { useCurrentUser } from "~/lib/hooks";
import { passwordProblem } from "~/lib/password";
import { cancelDeletion, changePassword, exportMyData, requestDeletion, updateNotifPrefs, updateProfile } from "~/lib/services/account";
import { logout } from "~/lib/services/auth";
import { errorMessage } from "~/lib/services/base";
import { toast } from "~/lib/toast";
import type { Channel, NotifCategory, NotifPrefs, ScholarProfile, User } from "~/lib/types";

const ZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "America/New_York"];

const profileSchema = z.object({
  fullName: z.string().min(2, "Enter your name."),
  mobile: z.string().refine((v) => !v || v.replace(/\D/g, "").length >= 10, "Enter a 10-digit mobile number."),
  timeZone: z.string(),
  discipline: z.string().min(1, "Choose your discipline."),
  status: z.string().min(1, "Choose your PhD status."),
  institution: z.string().min(2, "Enter your institution."),
  topic: z.string(),
  bio: z.string().max(500, "Keep it under 500 characters."),
});
type ProfileValues = z.infer<typeof profileSchema>;

function ProfileTab({ user }: { user: User }) {
  const p = user.profile;
  const form = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: { fullName: user.fullName, mobile: user.mobile ?? "", timeZone: user.timeZone ?? "Asia/Kolkata", discipline: p?.discipline ?? "", status: p?.status ?? "", institution: p?.institution ?? "", topic: p?.topic ?? "", bio: p?.bio ?? "" },
  });
  const [error, setError] = useState("");
  const save = async (v: ProfileValues) => {
    setError("");
    try {
      const status = STATUSES.find((s) => s.value === v.status);
      const profile: ScholarProfile = {
        mode: "full_time", methodology: "undecided", tools: [], challenges: [], goals: [], ...p,
        discipline: v.discipline, status: v.status, stageId: p?.status === v.status ? (p?.stageId ?? 1) : (status?.stageId ?? p?.stageId ?? 1),
        institution: v.institution, topic: v.topic.trim() || undefined, bio: v.bio.trim() || undefined,
      };
      await updateProfile({ fullName: v.fullName, mobile: v.mobile, timeZone: v.timeZone, profile });
      toast.success("Profile saved");
    } catch (e) { setError(errorMessage(e)); }
  };
  return (
    <form noValidate className="grid max-w-xl gap-4" onSubmit={form.handleSubmit(save)}>
      {error && <p role="alert" className="text-danger">{error}</p>}
      <FormField control={form.control} name="fullName" label="Full name">{(f) => <Input autoComplete="name" {...f} />}</FormField>
      <Input label="Email" value={user.email} readOnly hint={user.emailVerified ? "Verified" : "Not verified yet"} />
      <FormField control={form.control} name="mobile" label="Mobile number">{(f) => <Input inputMode="numeric" autoComplete="tel-national" {...f} />}</FormField>
      <FormField control={form.control} name="timeZone" label="Time zone">{(f) => <Select options={ZONES.map((z) => ({ value: z, label: z }))} {...f} />}</FormField>
      <FormField control={form.control} name="discipline" label="Discipline">{(f) => <Select placeholder="Choose" options={DISCIPLINES.map((d) => ({ value: d, label: d }))} {...f} />}</FormField>
      <FormField control={form.control} name="status" label="PhD status">{(f) => <Select placeholder="Choose" options={STATUSES.map((s) => ({ value: s.value, label: s.label }))} {...f} />}</FormField>
      <FormField control={form.control} name="institution" label="Institution">{(f) => <Input autoComplete="organization" {...f} />}</FormField>
      <FormField control={form.control} name="topic" label="Research topic">{(f) => <Input {...f} />}</FormField>
      <FormField control={form.control} name="bio" label="About you">{(f) => <Textarea {...f} />}</FormField>
      <Button type="submit" loading={form.formState.isSubmitting} className="self-start">Save profile</Button>
    </form>
  );
}

const pwSchema = z.object({ current: z.string().min(1, "Enter your current password."), next: z.string().min(1, "Choose a new password."), confirm: z.string() }).superRefine((v, ctx) => {
  const problem = passwordProblem(v.next);
  if (problem) ctx.addIssue({ code: "custom", path: ["next"], message: problem });
  if (v.confirm !== v.next) ctx.addIssue({ code: "custom", path: ["confirm"], message: "The passwords do not match." });
});

function SecurityTab() {
  const router = useRouter();
  const [error, setError] = useState("");
  const form = useForm<z.infer<typeof pwSchema>>({ resolver: zodResolver(pwSchema), defaultValues: { current: "", next: "", confirm: "" } });
  return (
    <div className="grid max-w-xl gap-8">
      <section aria-labelledby="pw">
        <h2 id="pw" className="mb-3 text-lg font-semibold">Change password</h2>
        <form noValidate className="grid gap-4" onSubmit={form.handleSubmit(async (v) => {
          setError("");
          try { await changePassword(v.current, v.next); form.reset(); toast.success("Password changed"); } catch (e) { setError(errorMessage(e)); }
        })}>
          {error && <p role="alert" className="text-danger">{error}</p>}
          <FormField control={form.control} name="current" label="Current password">{(f) => <Input type="password" autoComplete="current-password" {...f} />}</FormField>
          <FormField control={form.control} name="next" label="New password" hint="At least 10 characters.">{(f) => <Input type="password" autoComplete="new-password" {...f} />}</FormField>
          <FormField control={form.control} name="confirm" label="Repeat new password">{(f) => <Input type="password" autoComplete="new-password" {...f} />}</FormField>
          <Button type="submit" loading={form.formState.isSubmitting} className="self-start">Change password</Button>
        </form>
      </section>
      <section aria-labelledby="sess">
        <h2 id="sess" className="mb-2 text-lg font-semibold">Where you are logged in</h2>
        <p className="rounded-md border border-neutral-200 p-3 text-sm">This browser · active now</p>
        <Button variant="secondary" className="mt-3" onClick={async () => { await logout(); router.push("/login"); }}>Log out of all devices</Button>
        <p className="mt-2 text-xs text-muted">The prototype keeps one session per browser. The real app lists each device and signs them all out.</p>
      </section>
    </div>
  );
}

const CATEGORIES: [NotifCategory, string][] = [["account", "Account and security"], ["orders", "Orders and payments"], ["learning", "Course progress and certificates"], ["live", "Live session reminders"], ["mentoring", "Mentoring"], ["support", "Support and doubts"], ["marketing", "Offers and news"]];
const CHANNELS: [Channel, string][] = [["email", "Email"], ["whatsapp", "WhatsApp"], ["sms", "SMS"], ["in_app", "In app"]];

function NotificationsTab({ user }: { user: User }) {
  const [prefs, setPrefs] = useState<NotifPrefs>(user.notifPrefs);
  const [busy, setBusy] = useState(false);
  const locked = (c: NotifCategory, ch: Channel) => (c === "account" || c === "orders") && ch === "email"; // service emails can't be switched off
  return (
    <form className="grid max-w-2xl gap-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await updateNotifPrefs(prefs); setBusy(false); toast.success("Preferences saved"); }}>
      <p className="text-sm text-muted">Choose how we reach you. Account and order emails always stay on.</p>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <caption className="sr-only">Notification channels by category</caption>
        <thead><tr><th scope="col" className="py-2 pr-3">Category</th>{CHANNELS.map(([, l]) => <th key={l} scope="col" className="px-2 py-2 text-center">{l}</th>)}</tr></thead>
        <tbody>{CATEGORIES.map(([c, label]) => (
          <tr key={c} className="border-t border-neutral-200"><th scope="row" className="py-2 pr-3 font-normal">{label}</th>
            {CHANNELS.map(([ch, chLabel]) => (
              <td key={ch} className="px-2 text-center">
                <input type="checkbox" className="size-5" aria-label={`${label} by ${chLabel}`} checked={prefs[c][ch]} disabled={locked(c, ch)} onChange={(e) => setPrefs({ ...prefs, [c]: { ...prefs[c], [ch]: e.target.checked } })} />
              </td>
            ))}</tr>
        ))}</tbody>
      </table></div>
      <Button type="submit" loading={busy} className="self-start">Save preferences</Button>
    </form>
  );
}

function PrivacyTab({ user }: { user: User }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="grid max-w-xl gap-8">
      <section aria-labelledby="exp"><h2 id="exp" className="text-lg font-semibold">Download your data</h2>
        <p className="mt-1 text-sm text-muted">A JSON file with your profile, orders, progress and certificates.</p>
        <Button variant="secondary" className="mt-3" loading={busy} onClick={async () => { setBusy(true); const f = await exportMyData(); downloadText(f.filename, f.json, "application/json"); setBusy(false); }}>Download my data</Button></section>
      <section aria-labelledby="del"><h2 id="del" className="text-lg font-semibold">Delete my account</h2>
        {user.deletionRequestedAt ? (
          <div className="mt-2 grid gap-2"><p role="status">Deletion requested on {formatDateTime(user.deletionRequestedAt, "date")}. Your account will be deleted after 30 days.</p><Button variant="secondary" className="self-start" onClick={async () => { await cancelDeletion(); toast.success("Deletion cancelled"); }}>Cancel deletion</Button></div>
        ) : (
          <><p className="mt-1 text-sm text-muted">Your account is deleted after a 30-day grace period. Invoices are kept as the law requires.</p><Button variant="danger" className="mt-3" onClick={() => setConfirm(true)}>Request deletion</Button></>
        )}</section>
      <section aria-labelledby="grv"><h2 id="grv" className="text-lg font-semibold">Grievance officer</h2>
        <p className="mt-1 text-sm">{site.grievanceOfficer.name}: <a className="underline" href={`mailto:${site.grievanceOfficer.email}`}>{site.grievanceOfficer.email}</a>. See the <Link className="underline" href="/legal/privacy">privacy policy</Link>.</p></section>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Delete your account?" description="You can cancel within 30 days."
        footer={<><Button variant="ghost" onClick={() => setConfirm(false)}>Keep my account</Button><Button variant="danger" onClick={async () => { await requestDeletion(); setConfirm(false); toast.success("Deletion requested"); }}>Yes, delete</Button></>}>
        <p>Your courses, certificates and progress will be removed when the 30 days end.</p>
      </Modal>
    </div>
  );
}

export default function AccountPage() {
  const { user } = useCurrentUser();
  const [tab, setTab] = useState("profile");
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (["profile", "security", "notifications", "privacy"].includes(hash)) setTimeout(() => setTab(hash), 0);
  }, []);
  if (!user) return null;
  return (
    <>
      <PageTitle>Account</PageTitle>
      <PageHeader title="Account" />
      <Tabs label="Account sections" value={tab} onChange={setTab} tabs={[
        { id: "profile", label: "Profile", content: <ProfileTab user={user} /> },
        { id: "security", label: "Security", content: <SecurityTab /> },
        { id: "notifications", label: "Notifications", content: <NotificationsTab user={user} /> },
        { id: "privacy", label: "Privacy", content: <PrivacyTab user={user} /> },
      ]} />
    </>
  );
}

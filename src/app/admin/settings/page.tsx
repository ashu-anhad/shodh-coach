"use client";

import { useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { Button } from "~/components/ui/Button";
import { Checkbox, Input, Select, Textarea } from "~/components/ui/fields";
import { Tabs } from "~/components/ui/Tabs";
import { STATES } from "~/data/taxonomy";
import { API_MODE } from "~/lib/api/mode";
import { useAppState } from "~/lib/hooks";
import { saveSettings } from "~/lib/services/admin";
import type { SiteSettings } from "~/lib/types";

const Err = ({ m }: { m: string }) => (m ? <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{m}</p> : null);

function Branding({ s }: { s: SiteSettings }) {
  const run = useAction();
  const [v, setV] = useState(s.branding);
  const [e, setE] = useState("");
  return <form noValidate className="grid max-w-xl gap-3" onSubmit={async (ev) => { ev.preventDefault(); setE(""); await run(() => saveSettings({ branding: v }), "Branding saved", setE); }}><Err m={e} />
    <Input label="Site name" value={v.name} onChange={(x) => setV({ ...v, name: x.target.value })} /><Input label="Tagline" value={v.tagline} onChange={(x) => setV({ ...v, tagline: x.target.value })} /><Input label="Support email" type="email" value={v.supportEmail} onChange={(x) => setV({ ...v, supportEmail: x.target.value })} /><Input label="WhatsApp number (with country code)" value={v.whatsapp} onChange={(x) => setV({ ...v, whatsapp: x.target.value })} /><Button type="submit" className="self-start">Save branding</Button></form>;
}

function Tax({ s }: { s: SiteSettings }) {
  const run = useAction();
  const [v, setV] = useState({ ...s.tax, rate: String(s.tax.defaultRateBp / 100) });
  const [r, setR] = useState({ ...s.refund });
  const [e, setE] = useState("");
  return <form noValidate className="grid max-w-xl gap-3" onSubmit={async (ev) => { ev.preventDefault(); setE(""); await run(() => saveSettings({ tax: { legalName: v.legalName, gstin: v.gstin, stateCode: v.stateCode, sac: v.sac, address: v.address, defaultRateBp: Math.round(Number(v.rate) * 100) }, refund: r }), "Tax and refund settings saved", setE); }}><Err m={e} />
    <p className="text-sm text-muted">These appear on every invoice. Confirm them with your CA before launch.</p>
    <Input label="Legal name" value={v.legalName} onChange={(x) => setV({ ...v, legalName: x.target.value })} /><Input label="GSTIN" hint="Leave empty if you are not registered for GST: no GST is charged and receipts are bills of supply instead of tax invoices." value={v.gstin} onChange={(x) => setV({ ...v, gstin: x.target.value })} /><Textarea label="Address" rows={2} value={v.address} onChange={(x) => setV({ ...v, address: x.target.value })} />
    <div className="grid gap-3 sm:grid-cols-3"><Select label="Seller state" value={v.stateCode} onChange={(x) => setV({ ...v, stateCode: x.target.value })} options={STATES.map((st) => ({ value: st.code, label: st.name }))} /><Input label="SAC code" value={v.sac} onChange={(x) => setV({ ...v, sac: x.target.value })} /><Input label="GST rate (%)" inputMode="decimal" value={v.rate} onChange={(x) => setV({ ...v, rate: x.target.value })} /></div>
    <fieldset className="grid gap-3 rounded-md border border-neutral-200 p-3 sm:grid-cols-2"><legend className="px-1 font-medium">Refund policy</legend>
      <Input label="Course refund window (days)" inputMode="numeric" value={String(r.windowDays)} onChange={(x) => setR({ ...r, windowDays: Number(x.target.value) || 0 })} /><Input label="Most content completed (%)" inputMode="numeric" value={String(r.maxConsumedPct)} onChange={(x) => setR({ ...r, maxConsumedPct: Number(x.target.value) || 0 })} />
      <Input label="Tickets and bookings: hours before" inputMode="numeric" value={String(r.sessionHours)} onChange={(x) => setR({ ...r, sessionHours: Number(x.target.value) || 0 })} /><Input label="Membership: hours after first charge" inputMode="numeric" value={String(r.membershipHours)} onChange={(x) => setR({ ...r, membershipHours: Number(x.target.value) || 0 })} /></fieldset>
    <Button type="submit" className="self-start">Save tax and refunds</Button></form>;
}

function Integrations({ s }: { s: SiteSettings }) {
  const run = useAction();
  const [v, setV] = useState(s.integrations);
  const [e, setE] = useState("");
  return <form noValidate className="grid max-w-xl gap-4" onSubmit={async (ev) => { ev.preventDefault(); setE(""); await run(() => saveSettings({ integrations: v }), "Integrations saved", setE); }}><Err m={e} />
    <p className="text-sm text-muted">Third-party services stay external. Secret keys are never shown here; they live in the server environment.</p>
    <fieldset className="grid gap-2 rounded-md border border-neutral-200 p-3"><legend className="px-1 font-medium">Razorpay (payments)</legend><Checkbox label="Enabled" checked={v.razorpay.enabled} onChange={(x) => setV({ ...v, razorpay: { ...v.razorpay, enabled: x.target.checked } })} /><Select label="Mode" value={v.razorpay.mode} onChange={(x) => setV({ ...v, razorpay: { ...v.razorpay, mode: x.target.value as "test" | "live" } })} options={[{ value: "test", label: "Test" }, { value: "live", label: "Live" }]} /><Input label="Key ID" value={v.razorpay.keyId} onChange={(x) => setV({ ...v, razorpay: { ...v.razorpay, keyId: x.target.value } })} /></fieldset>
    <fieldset className="grid gap-2 rounded-md border border-neutral-200 p-3"><legend className="px-1 font-medium">YouTube (video)</legend><p className="text-sm text-muted">Lessons and live sessions use Unlisted videos on this channel. Paste each video&apos;s link in the studio.</p><Input label="Channel link" placeholder="https://www.youtube.com/@yourchannel" value={v.youtube?.channelUrl ?? ""} onChange={(x) => setV({ ...v, youtube: { channelUrl: x.target.value } })} /></fieldset>
    <fieldset className="grid gap-2 rounded-md border border-neutral-200 p-3"><legend className="px-1 font-medium">Email</legend><Checkbox label="Enabled" checked={v.email.enabled} onChange={(x) => setV({ ...v, email: { ...v.email, enabled: x.target.checked } })} /><Input label="Provider" value={v.email.provider} onChange={(x) => setV({ ...v, email: { ...v.email, provider: x.target.value } })} /></fieldset>
    <GoogleStatus google={s.integrations.google} />
    <Button type="submit" className="self-start">Save integrations</Button></form>;
}

/** Read-only: Google sign-in is switched on by the server environment, not here. */
function GoogleStatus({ google }: { google: SiteSettings["integrations"]["google"] }) {
  return (
    <section aria-labelledby="google-signin-status" className="grid gap-2 rounded-md border border-neutral-200 p-3">
      <h2 id="google-signin-status" className="font-sans text-base font-medium">Google sign-in</h2>
      {!API_MODE ? <p className="text-sm text-muted">Demo mode: &quot;Continue with Google&quot; opens a sample account chooser.</p>
        : google?.enabled ? <p className="text-sm"><span className="rounded bg-success-50 px-1.5 py-0.5 font-medium text-success-800">On</span> Client ID <code className="break-all">{google.clientId}</code></p>
        : <p className="text-sm"><span className="rounded bg-warning-50 px-1.5 py-0.5 font-medium text-warning-800">Off</span> Visitors who press &quot;Continue with Google&quot; are told it is not available yet. To switch it on, set <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> in the server environment (Vercel) and redeploy.</p>}
      <p className="text-sm text-muted">Authorised redirect URI on the Google OAuth client: <code className="break-all">https://www.shodhcoach.com/api/auth/google/callback</code></p>
    </section>
  );
}

function Maintenance({ s }: { s: SiteSettings }) {
  const run = useAction();
  const [v, setV] = useState(s.maintenance);
  const [e, setE] = useState("");
  return <form noValidate className="grid max-w-xl gap-3" onSubmit={async (ev) => { ev.preventDefault(); setE(""); await run(() => saveSettings({ maintenance: v }), v.on ? "Maintenance mode is ON" : "Maintenance mode is off", setE); }}><Err m={e} />
    <Checkbox label="Maintenance mode: show a holding page to everyone except staff" checked={v.on} onChange={(x) => setV({ ...v, on: x.target.checked })} /><Textarea label="Message shown to visitors" rows={3} value={v.message} onChange={(x) => setV({ ...v, message: x.target.value })} />
    <p className="text-sm text-muted">Staff, the login page and this admin area stay available so you can switch it off.</p><Button type="submit" className="self-start">Save</Button></form>;
}

export default function AdminSettingsPage() {
  const s = useAppState((x) => x.settings);
  return (
    <AdminPage title="Settings" description="Branding, tax and refunds, integrations and maintenance." permission={["settings.manage"]}>
      <Tabs label="Settings" tabs={[{ id: "b", label: "Branding", content: <Branding s={s} /> }, { id: "t", label: "Tax and refunds", content: <Tax s={s} /> }, { id: "i", label: "Integrations", content: <Integrations s={s} /> }, { id: "m", label: "Maintenance", content: <Maintenance s={s} /> }]} />
    </AdminPage>
  );
}

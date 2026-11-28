"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "~/components/ui/Button";
import { API_MODE } from "~/lib/api/mode";
import { homeFor } from "~/config/navigation";
import { DEMO_ACCOUNTS, DEMO_GROUPS, DEMO_PASSWORD } from "~/data/people";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { switchAccount } from "~/lib/services/auth";
import { resetDemo } from "~/lib/store";
import { toast } from "~/lib/toast";
import { Icon } from "./Icon";
import { StoreHydrator } from "./StoreHydrator";

/** Prototype-only panel: jump between demo accounts, reset the sample data, open the mock mailbox. */
export function DemoBar() {
  // The store loader lives here, so it stays mounted in API mode where the demo controls are hidden.
  return API_MODE ? <StoreHydrator /> : <DemoControls />;
}

function DemoControls() {
  const [open, setOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const { user } = useCurrentUser();
  const users = useAppState((s) => s.users);
  const mail = useAppState((s) => s.mailbox);
  const router = useRouter();

  return (
    <div className="fixed bottom-3 left-3 z-50 print:hidden">
      <StoreHydrator />
      {open && (
        <div className="mb-2 w-72 rounded-lg border border-neutral-300 bg-white p-3 text-sm shadow-xl" role="dialog" aria-label="Prototype controls">
          <p className="font-semibold">Prototype with sample data</p>
          <p className="mt-1 text-muted">Everything you do is saved only in this browser. No backend is connected.</p>
          <p className="mt-2 text-xs text-muted">Signed in as: <strong>{user ? user.fullName : "nobody"}</strong></p>

          <p className="mt-3 text-xs font-semibold tracking-wide text-muted uppercase">Switch demo account</p>
          <ul className="mt-1 flex max-h-64 flex-col overflow-y-auto">
            {DEMO_GROUPS.flatMap((g) => [<li key={`g-${g}`} className="px-2 pt-2 text-xs font-semibold text-muted uppercase">{g}</li>, ...DEMO_ACCOUNTS.filter((x) => x.group === g).map((a) => {
              const account = users.find((u) => u.id === a.id);
              return (
                <li key={a.id}>
                  <button
                    type="button"
                    className="min-h-tap w-full rounded-md px-2 text-left hover:bg-neutral-100"
                    onClick={() => {
                      if (account?.status === "blocked") { toast.error("Your account is blocked. Contact support."); return; }
                      switchAccount(a.id);
                      setOpen(false);
                      router.push(account ? homeFor(account) : "/dashboard");
                    }}
                  >
                    {a.label}
                  </button>
                </li>
              );
            })])}
            <li>
              <button type="button" className="min-h-tap w-full rounded-md px-2 text-left hover:bg-neutral-100" onClick={() => { switchAccount(null); setOpen(false); router.push("/"); }}>
                Sign out (visitor)
              </button>
            </li>
          </ul>
          <p className="mt-1 text-xs text-muted">All demo accounts use the password <code>{DEMO_PASSWORD}</code>.</p>

          <div className="mt-3 flex flex-col gap-2">
            <Link href="/dev/mailbox" onClick={() => setOpen(false)} className="inline-flex min-h-tap items-center gap-2 rounded-md px-2 text-accent-800 hover:bg-neutral-100">
              <Icon name="mail" /> Mock mailbox ({mail.length})
            </Link>
            {confirmReset ? (
              <div className="rounded-md bg-warning-50 p-2">
                <p className="text-warning-800">Erase everything you did and restore the sample data?</p>
                <div className="mt-2 flex gap-2">
                  <Button size="sm" variant="danger" onClick={() => { resetDemo(); setConfirmReset(false); setOpen(false); toast.success("Sample data restored"); router.push("/"); }}>Reset</Button>
                  <Button size="sm" variant="secondary" onClick={() => setConfirmReset(false)}>Cancel</Button>
                </div>
              </div>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => setConfirmReset(true)}>Reset sample data</Button>
            )}
          </div>
        </div>
      )}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex size-11 items-center justify-center rounded-full bg-neutral-900 text-white shadow-lg hover:bg-neutral-700"
      >
        <Icon name="settings" />
        <span className="sr-only">Prototype controls</span>
      </button>
    </div>
  );
}

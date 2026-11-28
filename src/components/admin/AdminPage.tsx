"use client";

import { NeedPermission } from "~/components/studio/NeedPermission";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";

/** Wraps an admin screen: permission guard, page title and header. */
export function AdminPage({ title, description, permission, actions, children }: { title: string; description?: string; permission: string[]; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <NeedPermission any={permission}>
      <PageTitle>{title}</PageTitle>
      <PageHeader title={title} description={description} actions={actions} />
      {children}
    </NeedPermission>
  );
}

/** Runs an admin action and reports the result as a toast, or the error message under the form. */
export function useAction() {
  return async (fn: () => Promise<unknown>, ok: string, onError?: (m: string) => void) => {
    const { toast } = await import("~/lib/toast");
    const { errorMessage } = await import("~/lib/services/base");
    try { await fn(); toast.success(ok); return true; } catch (e) { if (onError) onError(errorMessage(e)); else toast.error(errorMessage(e)); return false; }
  };
}

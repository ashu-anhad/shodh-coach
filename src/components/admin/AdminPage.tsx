"use client";

import { usePathname } from "next/navigation";

import { NeedPermission } from "~/components/studio/NeedPermission";
import { ADMIN_NAV } from "~/config/navigation";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";

/** Wraps an admin screen: permission guard, page title and header. The icon is the one this page has in the Admin menu. */
export function AdminPage({ title, description, permission, actions, children }: { title: string; description?: string; permission: string[]; actions?: React.ReactNode; children: React.ReactNode }) {
  const pathname = usePathname();
  const item = ADMIN_NAV.filter((n) => pathname === n.href || pathname?.startsWith(`${n.href}/`)).sort((a, b) => b.href.length - a.href.length)[0];
  return (
    <NeedPermission any={permission}>
      <PageTitle>{title}</PageTitle>
      <PageHeader title={title} description={description} actions={actions} icon={item?.icon} eyebrow="Admin" />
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

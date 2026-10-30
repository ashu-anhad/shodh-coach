import { data, redirect } from "react-router";

import { queryClient } from "~/lib/query";
import { type Me, meQuery } from "./me";
import { isStaff } from "./permissions";
import { loginUrl } from "./redirects";

/** Paths a user who hasn't finished onboarding may still open (module 03). */
const ONBOARDING_EXEMPT = ["/onboarding", "/account"];

function pathOf(request: Request): string {
  const url = new URL(request.url);
  return url.pathname + url.search;
}

/** For `clientLoader`s: return the user, or redirect to login (and to onboarding if unfinished). */
export async function requireUser(request: Request): Promise<Me> {
  const me = await queryClient.ensureQueryData(meQuery);
  if (!me) throw redirect(loginUrl(pathOf(request)));
  const { pathname } = new URL(request.url);
  const exempt = ONBOARDING_EXEMPT.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (!me.onboarded && !exempt) throw redirect("/onboarding");
  return me;
}

/** For admin `clientLoader`s: the user must be staff, otherwise a 403 page. */
export async function requireStaff(request: Request): Promise<Me> {
  const me = await queryClient.ensureQueryData(meQuery);
  if (!me) throw redirect(loginUrl(pathOf(request)));
  if (!isStaff(me)) throw data({ message: "forbidden" }, { status: 403 });
  return me;
}

import { queryOptions, useQuery } from "@tanstack/react-query";
import type { Client } from "openapi-fetch";

import { api } from "~/lib/api/client";
import { ApiError, unwrap } from "~/lib/api/errors";

/** `GET /api/auth/me` response for a logged-in user (contract from module 02). */
export interface Me {
  id: string;
  email: string;
  full_name: string;
  email_verified: boolean;
  roles: string[];
  permissions: string[];
  onboarded: boolean;
  avatar_url?: string | null;
  timezone?: string | null;
}

// Module 02 adds the auth endpoints to the OpenAPI schema. Until then they are typed here and called
// through the same shared client (same cookies and CSRF middleware). Delete this once `make
// api-client` generates them, and use `api` directly.
interface AuthPaths {
  "/api/auth/me": {
    get: { responses: { 200: { content: { "application/json": Me | null } } } };
  };
  "/api/auth/logout": {
    post: { responses: { 204: { content: never } } };
  };
}
const authApi = api as unknown as Client<AuthPaths>;

export const ME_QUERY_KEY = ["me"] as const;

/** The logged-in user, or `null` when logged out. */
export async function fetchMe(): Promise<Me | null> {
  try {
    return (await unwrap(authApi.GET("/api/auth/me"))) ?? null;
  } catch (error) {
    // 401: logged out. 404: the endpoint isn't deployed yet (before module 02), so nobody is logged in.
    if (error instanceof ApiError && (error.status === 401 || error.status === 404)) return null;
    throw error;
  }
}

export const meQuery = queryOptions({
  queryKey: ME_QUERY_KEY,
  queryFn: fetchMe,
  meta: { silent: true },
});

export function useMe() {
  return useQuery(meQuery);
}

export async function logoutRequest(): Promise<void> {
  try {
    await unwrap(authApi.POST("/api/auth/logout"));
  } catch (error) {
    // Already logged out: nothing to do.
    if (error instanceof ApiError && error.status === 401) return;
    throw error;
  }
}

import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";

import { errorMessage, isUnauthorized } from "./api/errors";
import { toast } from "./toast";

declare module "@tanstack/react-query" {
  interface Register {
    // `meta: { silent: true }` on a query or mutation skips the global error toast
    // (use it when the component shows the error itself, e.g. inline form errors).
    queryMeta: { silent?: boolean };
    mutationMeta: { silent?: boolean };
  }
}

type UnauthorizedHandler = () => void;
let onUnauthorized: UnauthorizedHandler = () => {};

/** Root registers this so a 401 on a protected route sends the user to `/login?next=<path>`. */
export function setUnauthorizedHandler(handler: UnauthorizedHandler) {
  onUnauthorized = handler;
}

function handleError(error: unknown, silent: boolean | undefined) {
  if (isUnauthorized(error)) {
    onUnauthorized();
    return;
  }
  if (!silent) toast.error(errorMessage(error));
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => handleError(error, query.meta?.silent),
    }),
    mutationCache: new MutationCache({
      onError: (error, _vars, _ctx, mutation) => handleError(error, mutation.meta?.silent),
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // One retry for transient failures; never retry a 401.
        retry: (failureCount, error) => !isUnauthorized(error) && failureCount < 1,
        refetchOnWindowFocus: false,
      },
    },
  });
}

/** The app's single QueryClient, shared by components and route `clientLoader`s. */
export const queryClient = createQueryClient();

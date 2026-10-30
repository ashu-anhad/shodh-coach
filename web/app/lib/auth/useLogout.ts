import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";

import { logoutRequest } from "./me";

/** Log out: `POST /api/auth/logout`, clear the query cache, go home. */
export function useLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: logoutRequest,
    onSettled: async () => {
      // Clear even if the request failed (session may already be gone): never show stale user data.
      queryClient.clear();
      await navigate("/");
    },
  });
}

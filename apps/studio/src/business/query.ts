import { QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { api } from "../api/client.ts";
import { createEndpoints } from "../api/endpoints.ts";
import type { ApiError, ApiResult } from "../api/errors.ts";
import { errorMessage } from "../api/messages.ts";
import { createProductionEndpoints } from "../api/production.ts";
import { siteUrl } from "../api/server.ts";
import { live } from "../sync/live.ts";

export const endpoints = createEndpoints(api);
export const production = createProductionEndpoints(api);

/** An API error on the throwing side of TanStack Query. */
export class ApiFailure extends Error {
  readonly error: ApiError;
  constructor(error: ApiError) {
    super(errorMessage(error));
    this.name = "ApiFailure";
    this.error = error;
  }
}

export async function unwrap<T>(result: Promise<ApiResult<T>>): Promise<T> {
  const r = await result;
  if (!r.ok) throw new ApiFailure(r.error);
  return r.data;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Clients act from their links at any time: opening a screen always asks again.
      staleTime: 0,
      // Refusals will not change on retry; dropped connections and server hiccups might.
      retry: (count, error) =>
        count < 1 &&
        error instanceof ApiFailure &&
        (error.error.kind === "network" || error.error.kind === "server"),
      // Offline is reported by the call itself rather than leaving the screen loading forever.
      networkMode: "always",
    },
  },
});

/** Every query of an organisation sits under `["org", id]`, so one call refreshes them all. */
export const keys = {
  orgs: ["orgs"] as const,
  capabilities: ["capabilities"] as const,
  notifications: ["notifications"] as const,
  org: (id: string) => ["org", id] as const,
  of: (id: string, ...rest: unknown[]) => ["org", id, ...rest] as const,
};

/** What the server announces is asked for again; screens do not poll while it does. */
live.subscribe((event) => {
  if (event.topic === "resync") void queryClient.invalidateQueries();
  else if (event.topic === "notifications")
    void queryClient.invalidateQueries({ queryKey: keys.notifications });
  else if ((event.topic === "activity" || event.topic === "project") && event.org_id)
    void queryClient.invalidateQueries({
      queryKey: keys.org(event.org_id),
      // A reviewed design never changes; a saved document only moves projects and deliveries.
      predicate: ({ queryKey }) =>
        !queryKey.includes("document") &&
        (event.topic === "activity" || ["projects", "delivery"].includes(queryKey[2] as string)),
    });
});

export const useCapabilities = () =>
  useQuery({
    queryKey: keys.capabilities,
    queryFn: () => unwrap(endpoints.capabilities()),
    staleTime: 5 * 60_000,
  });

/** The start of every link made for someone else. */
export const useSite = () => siteUrl(useCapabilities().data?.app_url);

export const useMembers = (orgId: string, enabled = true) =>
  useQuery({
    queryKey: keys.of(orgId, "members"),
    queryFn: () => unwrap(endpoints.members.list(orgId)),
    enabled,
  });

export const useClients = (orgId: string, enabled = true) =>
  useQuery({
    queryKey: keys.of(orgId, "clients"),
    queryFn: () => unwrap(endpoints.clients.list(orgId)),
    enabled,
  });

export const useWorkspaces = (orgId: string) =>
  useQuery({
    queryKey: keys.of(orgId, "workspaces"),
    queryFn: () => unwrap(endpoints.workspaces.list(orgId)),
  });

export const useOrgProjects = (orgId: string) =>
  useQuery({
    queryKey: keys.of(orgId, "projects"),
    queryFn: () => unwrap(api.projects.listInOrg(orgId)),
  });

export const useActivity = (orgId: string) =>
  useQuery({
    queryKey: keys.of(orgId, "activity"),
    queryFn: () => unwrap(endpoints.activity(orgId, 50)),
  });

/**
 * One server write: busy flag, the refusal in plain words, and a refresh of what it changed.
 * `run` resolves to the data, or undefined when it was refused.
 */
export function useAction(...invalidate: (readonly unknown[])[]) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(invalidate);
  const run = useCallback(
    async <T>(call: () => Promise<ApiResult<T>>): Promise<{ data: T } | undefined> => {
      setBusy(true);
      setError(null);
      const r = await call();
      // Even a refusal means the screen may be out of date (role changed, object gone).
      await Promise.all(
        (JSON.parse(key) as unknown[][]).map((queryKey) => client.invalidateQueries({ queryKey })),
      );
      setBusy(false);
      if (r.ok) return { data: r.data };
      setError(errorMessage(r.error));
      return undefined;
    },
    [client, key],
  );
  return { run, busy, error, clear: useCallback(() => setError(null), []) };
}

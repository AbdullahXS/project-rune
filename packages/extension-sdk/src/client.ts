import { type ApiRequest, RuneError } from "./protocol.ts";

/** Sends one API request and resolves with the JSON body. */
export type Transport = (request: ApiRequest) => Promise<unknown>;

export interface Page<T> {
  items: T[];
  next_cursor: string | null;
}

export interface Caller {
  organisation_id: string;
  kind: "key" | "extension";
  scopes: string[];
  workspace_ids: string[] | null;
}

export interface Workspace {
  id: string;
  name: string;
  client_id: string | null;
  archived: boolean;
}

export interface Project {
  id: string;
  workspace_id: string;
  name: string;
  kind: string;
  revision: number;
  created_at: string;
  updated_at: string;
}

export interface Resource {
  id: string;
  workspace_id: string | null;
  name: string;
  kind: string;
  tags: string[];
  mime: string;
  bytes: number;
  width: number | null;
  height: number | null;
  sha256: string;
  created_at: string;
}

export type Priority = "low" | "normal" | "high" | "urgent";

export type JobStatus =
  | "backlog"
  | "in_production"
  | "in_review"
  | "changes_requested"
  | "approved"
  | "delivered"
  | "cancelled";

export interface Job {
  id: string;
  workspace_id: string;
  title: string;
  description: string;
  priority: Priority;
  due_date: string | null;
  status: JobStatus;
  project_id: string | null;
  version: number;
  assignee_ids: string[];
  created_at: string;
  updated_at: string;
}

export interface WorkRequest {
  id: string;
  workspace_id: string;
  title: string;
  category: string;
  description: string;
  priority: Priority;
  wanted_by: string | null;
  status: "submitted" | "accepted" | "declined" | "withdrawn";
  job_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface PageQuery {
  [key: string]: string | number | undefined;
  limit?: number;
  cursor?: string;
}

export function createClient(send: Transport) {
  const get = <T>(path: string, query?: ApiRequest["query"]) =>
    send({ method: "GET", path, query }) as Promise<T>;
  const post = <T>(path: string, body: unknown, idempotencyKey?: string) =>
    send({ method: "POST", path, body, idempotencyKey }) as Promise<T>;
  const id = encodeURIComponent;
  return {
    me: () => get<Caller>("/v1/me"),
    workspaces: {
      /** Needs `workspaces:read`. */
      list: () => get<{ items: Workspace[] }>("/v1/workspaces"),
    },
    projects: {
      list: (query?: PageQuery & { workspace_id?: string }) =>
        get<Page<Project>>("/v1/projects", query),
      get: (project: string) => get<Project>(`/v1/projects/${id(project)}`),
      document: (project: string) =>
        get<{ revision: number; document: unknown }>(`/v1/projects/${id(project)}/document`),
    },
    resources: {
      list: (query?: PageQuery & { q?: string; workspace_id?: string }) =>
        get<Page<Resource>>("/v1/resources", query),
    },
    clients: {
      list: (query?: PageQuery) => get<Page<{ id: string; name: string }>>("/v1/clients", query),
    },
    requests: {
      list: (query?: PageQuery & { workspace_id?: string }) =>
        get<Page<WorkRequest>>("/v1/requests", query),
      create: (
        body: { workspace_id: string; title: string; description?: string; priority?: Priority },
        idempotencyKey?: string,
      ) => post<WorkRequest>("/v1/requests", body, idempotencyKey),
    },
    jobs: {
      list: (query?: PageQuery & { workspace_id?: string; status?: JobStatus }) =>
        get<Page<Job>>("/v1/jobs", query),
      create: (
        body: { workspace_id: string; title: string; due_date?: string; priority?: Priority },
        idempotencyKey?: string,
      ) => post<Job>("/v1/jobs", body, idempotencyKey),
      transition: (job: string, body: { to: JobStatus; version?: number }, key?: string) =>
        post<Job>(`/v1/jobs/${id(job)}/transition`, body, key),
    },
  };
}

export type RuneClient = ReturnType<typeof createClient>;

/** Every item of a paged list, following cursors. */
export async function all<T>(
  list: (query: PageQuery) => Promise<Page<T>>,
  max = 500,
): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ limit: 100, cursor });
    items.push(...page.items);
    cursor = page.next_cursor ?? undefined;
  } while (cursor && items.length < max);
  return items.slice(0, max);
}

export function urlFor(base: string, request: ApiRequest): URL {
  // A path such as "/api" means this origin.
  const url = new URL(base.replace(/\/$/, "") + request.path, globalThis.location?.origin);
  for (const [name, value] of Object.entries(request.query ?? {})) {
    if (value !== undefined) url.searchParams.set(name, String(value));
  }
  return url;
}

export async function readReply(response: Response): Promise<unknown> {
  const body = (await response.json().catch(() => null)) as {
    error?: { code?: string; message?: string };
  } | null;
  if (response.ok) return body;
  throw new RuneError({
    code: body?.error?.code ?? "http_error",
    message: body?.error?.message ?? `HTTP ${response.status}`,
    status: response.status,
  });
}

/** For servers and scripts holding an API key. Do not put a key in browser code. */
export function keyTransport(
  base: string,
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Transport {
  return async (request) => {
    const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}` };
    if (request.body !== undefined) headers["Content-Type"] = "application/json";
    if (request.idempotencyKey) headers["Idempotency-Key"] = request.idempotencyKey;
    const response = await fetcher(urlFor(base, request), {
      method: request.method,
      headers,
      body: request.body === undefined ? undefined : JSON.stringify(request.body),
      redirect: "error",
    });
    return readReply(response);
  };
}

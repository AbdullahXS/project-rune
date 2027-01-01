import { isTauri } from "@tauri-apps/api/core";
import createClient from "openapi-fetch";
import { createStore, type StoreApi } from "zustand/vanilla";
import { createDesktopTokens } from "./desktop-tokens.ts";
import { type ApiResult, networkError, toApiError } from "./errors.ts";
import { localChosen, localFetch } from "./local.ts";
import type { components, paths } from "./schema";
import { apiBase } from "./server.ts";
import { cookieTokens, type TokenStrategy } from "./tokens.ts";
import { type SendForm, type UploadOptions, xhrSend } from "./upload.ts";

export type User = components["schemas"]["UserOut"];
export type RemoteProjectSummary = components["schemas"]["ProjectSummary"];
export type RemoteProject = components["schemas"]["ProjectOut"];
export type RemoteVersion = components["schemas"]["SnapshotSummary"];
export type ProjectAsset = components["schemas"]["AssetOut"];

/**
 * `unknown`: not yet checked (app just loaded). `signedOut` is a normal, first-class state.
 * Only a definitive rejection from the server moves us to `signedOut`; a network failure never does.
 */
export type SessionState =
  | { status: "unknown"; user: null }
  | { status: "signedOut"; user: null }
  | { status: "signedIn"; user: User };

/** Calls that must never trigger the refresh-and-retry dance themselves. */
const NO_REFRESH = /\/auth\/(login|register|refresh|logout|mfa\/verify)$/;

export interface ApiOptions {
  /** `import.meta.env.VITE_API_URL ?? "/api"` in the app; absolute in tests. */
  baseUrl: string;
  fetch?: typeof fetch;
  /** Transport for multipart uploads; replaced in tests. */
  sendForm?: SendForm;
  /** How requests are authenticated. Cookies unless a platform says otherwise. */
  tokens?: TokenStrategy;
}

/** The plumbing other typed modules build on: refresh, auth headers and error shape live here. */
export interface Http {
  readonly client: ReturnType<typeof createClient<paths>>;
  call<T>(
    run: () => Promise<{ data?: T; error?: unknown; response: Response }>,
  ): Promise<ApiResult<T>>;
  /** Multipart POST with upload progress. `path` is relative to the API base. */
  upload<T>(path: string, form: FormData, options?: UploadOptions): Promise<ApiResult<T>>;
}

export interface Api {
  readonly http: Http;
  readonly session: StoreApi<SessionState>;
  /** Restore a session from the cookies, if any. Safe to call repeatedly. */
  restore(): Promise<void>;
  login(email: string, password: string): Promise<ApiResult<User>>;
  /** `invitation` is the token of an invitation link, for servers where sign-ups are closed. */
  register(
    email: string,
    password: string,
    displayName: string,
    invitation?: string,
  ): Promise<ApiResult<User>>;
  logout(): Promise<void>;
  /** Second step of sign-in after `login` failed with `mfa_required`. */
  verifyMfa(mfaToken: string, code: string): Promise<ApiResult<User>>;
  /** The server ended this session (for example the account was deleted). */
  endSession(): void;
  isSignedIn(): boolean;
  projects: {
    list(): Promise<ApiResult<RemoteProjectSummary[]>>;
    get(id: string): Promise<ApiResult<RemoteProject>>;
    create(body: {
      name: string;
      kind: string;
      document: Record<string, unknown>;
    }): Promise<ApiResult<RemoteProject>>;
    putDocument(
      id: string,
      body: { baseRevision: number; document: Record<string, unknown> },
    ): Promise<ApiResult<components["schemas"]["RevisionOut"]>>;
    /** Earlier versions on the server, newest first. */
    versions(id: string): Promise<ApiResult<RemoteVersion[]>>;
    version(id: string, versionId: string): Promise<ApiResult<{ document: unknown }>>;
    /** Keeps the design that is on the server now. */
    keepVersion(id: string, label: string): Promise<ApiResult<RemoteVersion>>;
    remove(id: string): Promise<ApiResult<unknown>>;
    /** A personal cloud project becomes a workspace project. */
    move(id: string, workspaceId: string): Promise<ApiResult<RemoteProjectSummary>>;
    createInWorkspace(
      orgId: string,
      body: {
        name: string;
        kind: string;
        workspace_id: string;
        document?: Record<string, unknown>;
      },
    ): Promise<ApiResult<RemoteProject>>;
    /** Every project of an organisation the caller can see. */
    listInOrg(orgId: string, workspaceId?: string): Promise<ApiResult<RemoteProjectSummary[]>>;
    uploadAsset(
      id: string,
      bytes: Uint8Array,
      mime: string,
      options?: UploadOptions,
    ): Promise<ApiResult<ProjectAsset>>;
    getAsset(id: string, sha256: string): Promise<ApiResult<ArrayBuffer>>;
  };
  orgIds(): Promise<ApiResult<string[]>>;
  /** What this server allows; absent in a double that does not care. */
  capabilities?(): Promise<ApiResult<{ max_upload_bytes: number }>>;
}

/**
 * POST /projects and PUT /projects/{id}/document read a raw body, so the generated schema has no
 * requestBody for them yet. This is the one place that bridges that gap; drop the cast once the
 * spec documents those bodies.
 */
const withBody = (body: unknown) => ({ body }) as { body?: never };

type Renewal = "here" | "elsewhere" | "refused";

/** How long to wait for a tab that holds the turn and does not finish. */
const TURN_MS = 20_000;

/**
 * One tab or window after the other. Without this ability (an address without https, an old browser)
 * or when a turn never ends, it goes ahead: the server gives tabs that ask within a few seconds of
 * each other the same tokens (ADR-0055).
 */
async function inTurn<T>(name: string, work: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return work();
  let begun = false;
  try {
    return await locks.request(name, { signal: AbortSignal.timeout(TURN_MS) }, () => {
      begun = true;
      return work();
    });
  } catch (error) {
    if (begun) throw error;
    return work();
  }
}

export function createApi(options: ApiOptions): Api {
  const tokens = options.tokens ?? cookieTokens;
  const baseUrl = options.baseUrl.replace(/\/$/, "");
  const rawFetch: typeof fetch = (input, init) => (options.fetch ?? globalThis.fetch)(input, init);
  const session = createStore<SessionState>(() => ({ status: "unknown", user: null }));
  const setUser = (user: User) => session.setState({ status: "signedIn", user }, true);
  const setSignedOut = () => {
    void tokens.clear();
    session.setState({ status: "signedOut", user: null }, true);
  };

  // Single-flight: concurrent 401s share one refresh round-trip (refresh tokens rotate; a second
  // parallel refresh would look like token reuse to the server). Other tabs and windows hold the
  // same tokens, so they take turns, and whoever waited looks first whether it is done already.
  let refreshing: Promise<Renewal> | undefined;
  /** `sent`: when the request went out that was refused; nothing if another tab's did not help. */
  const refresh = (sent?: number): Promise<Renewal> => {
    refreshing ??= inTurn(`rune-session:${baseUrl}`, async (): Promise<Renewal> => {
      if (sent !== undefined && tokens.renewedSince?.(sent)) return "elsewhere";
      // A network failure here rejects on purpose: we keep the session state and let the caller
      // treat it as offline instead of signing the user out.
      const body = await tokens.refreshBody();
      const res = await rawFetch(`${baseUrl}/auth/refresh`, {
        method: "POST",
        credentials: tokens.credentials,
        headers: {
          ...(await tokens.headers("POST")),
          ...(body && { "content-type": "application/json" }),
        },
        ...(body && { body: JSON.stringify(body) }),
      });
      if (res.ok) {
        const issued = (await res.json().catch(() => null)) as
          | components["schemas"]["AuthOut"]
          | null;
        if (issued) await tokens.accept(issued);
        if (issued?.user) setUser(issued.user);
        return "here";
      }
      // Only this says that the session is over. Too many requests, a server that is starting or
      // something in between is trouble on the way, and the tokens are kept.
      if (res.status !== 401) throw new Error(`Refresh failed (${res.status})`);
      setSignedOut();
      return "refused";
    }).finally(() => {
      refreshing = undefined;
    });
    return refreshing;
  };

  const withAuth = async (request: Request): Promise<Request> => {
    for (const [name, value] of Object.entries(await tokens.headers(request.method)))
      request.headers.set(name, value);
    return request;
  };

  const authFetch = async (request: Request): Promise<Response> => {
    if (NO_REFRESH.test(new URL(request.url).pathname)) return rawFetch(await withAuth(request));
    return renewing(
      async () => rawFetch(await withAuth(request.clone())),
      (res) => res.status,
    );
  };

  /** Sends, and sends again with new tokens where the old ones were refused. */
  async function renewing<R>(send: () => Promise<R>, status: (r: R) => number): Promise<R> {
    const sent = Date.now();
    let res = await send();
    if (status(res) !== 401) return res;
    let renewal = await refresh(sent);
    if (renewal === "elsewhere") {
      res = await send();
      if (status(res) !== 401) return res;
      renewal = await refresh();
    }
    if (renewal === "refused") return res;
    res = await send();
    if (status(res) === 401 && renewal === "here") setSignedOut();
    return res;
  }

  const client = createClient<paths>({
    baseUrl,
    credentials: tokens.credentials,
    fetch: authFetch,
  });

  /** A successful sign-in: keep what the strategy needs, then publish the user. */
  const signedIn = async (r: ApiResult<components["schemas"]["AuthOut"]>) => {
    if (!r.ok) return r;
    await tokens.accept(r.data);
    setUser(r.data.user);
    return { ok: true as const, data: r.data.user };
  };

  async function call<T>(
    run: () => Promise<{ data?: T; error?: unknown; response: Response }>,
  ): Promise<ApiResult<T>> {
    try {
      const { data, error, response } = await run();
      if (response.ok) return { ok: true, data: data as T };
      return { ok: false, error: toApiError(response.status, error) };
    } catch (cause) {
      return { ok: false, error: networkError(cause) };
    }
  }

  const sendForm = options.sendForm ?? xhrSend;
  async function upload<T>(
    path: string,
    form: FormData,
    opts: UploadOptions = {},
  ): Promise<ApiResult<T>> {
    const send = async () =>
      sendForm(`${baseUrl}${path}`, form, await tokens.headers("POST"), opts);
    try {
      const res = await renewing(send, (r) => r.status);
      if (res.status >= 200 && res.status < 300) return { ok: true, data: res.body as T };
      return { ok: false, error: toApiError(res.status, res.body) };
    } catch (cause) {
      return { ok: false, error: networkError(cause) };
    }
  }

  /** Cursor pagination, capped so a broken server cannot loop us forever. */
  async function all<T>(
    page: (cursor?: string) => Promise<ApiResult<{ items: T[]; next_cursor?: string | null }>>,
  ): Promise<ApiResult<T[]>> {
    const items: T[] = [];
    let cursor: string | undefined;
    for (let n = 0; n < 20; n++) {
      const r = await page(cursor);
      if (!r.ok) return r;
      items.push(...r.data.items);
      if (!r.data.next_cursor) break;
      cursor = r.data.next_cursor;
    }
    return { ok: true, data: items };
  }

  return {
    session,
    http: { client, call, upload },
    endSession: setSignedOut,
    isSignedIn: () => session.getState().status === "signedIn",

    async restore() {
      const r = await call(() => client.GET("/auth/me"));
      if (r.ok) setUser(r.data);
      else if (r.error.kind === "unauthorized") setSignedOut();
      // Network/server trouble: stay `unknown`; the UI treats that like signed out but retains local work.
    },

    async login(email, password) {
      return signedIn(
        await call(() =>
          client.POST("/auth/login", { body: { email, password, client: tokens.client } }),
        ),
      );
    },

    async register(email, password, displayName, invitation) {
      const r = await call(() =>
        client.POST("/auth/register", {
          body: {
            email,
            password,
            display_name: displayName,
            ...(invitation && { invitation }),
          },
        }),
      );
      if (!r.ok) return r;
      // Registration only ever sets cookies; a token client signs in right after it.
      if (tokens.client === "desktop") return this.login(email, password);
      return signedIn(r);
    },

    async logout() {
      const body = (await tokens.refreshBody()) ?? { client: tokens.client };
      await call(() => client.POST("/auth/logout", { body }));
      // Whatever the server said, this device is signed out.
      setSignedOut();
    },

    async verifyMfa(mfaToken, code) {
      return signedIn(
        await call(() =>
          client.POST("/auth/mfa/verify", {
            body: { mfa_token: mfaToken, code, client: tokens.client },
          }),
        ),
      );
    },

    capabilities: () => call(() => client.GET("/capabilities")),
    async orgIds() {
      const r = await call(() => client.GET("/orgs"));
      return r.ok ? { ok: true, data: r.data.map((o) => o.id) } : r;
    },

    projects: {
      list: () =>
        all((cursor) =>
          call(() =>
            client.GET("/projects", {
              params: { query: { limit: 100, ...(cursor && { cursor }) } },
            }),
          ),
        ),
      listInOrg: (orgId, workspaceId) =>
        all((cursor) =>
          call(() =>
            client.GET("/orgs/{org_id}/projects", {
              params: {
                path: { org_id: orgId },
                query: {
                  limit: 100,
                  ...(cursor && { cursor }),
                  ...(workspaceId && { workspace_id: workspaceId }),
                },
              },
            }),
          ),
        ),
      createInWorkspace: (orgId, body) =>
        call(() =>
          client.POST("/orgs/{org_id}/projects", {
            params: { path: { org_id: orgId } },
            ...withBody(body),
          }),
        ),
      move: (id, workspaceId) =>
        call(() =>
          client.POST("/projects/{project_id}/move", {
            params: { path: { project_id: id } },
            body: { workspace_id: workspaceId },
          }),
        ),
      remove: (id) =>
        call(() =>
          client.DELETE("/projects/{project_id}", { params: { path: { project_id: id } } }),
        ),
      uploadAsset: (id, bytes, mime, opts) => {
        const form = new FormData();
        form.append("file", new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime }), "asset");
        return upload<ProjectAsset>(`/projects/${encodeURIComponent(id)}/assets`, form, opts);
      },
      getAsset: (id, sha256) =>
        call(
          () =>
            client.GET("/projects/{project_id}/assets/{sha256}", {
              params: { path: { project_id: id, sha256 } },
              parseAs: "arrayBuffer",
            }) as Promise<{ data?: ArrayBuffer; error?: unknown; response: Response }>,
        ),
      get: (id) =>
        call(() => client.GET("/projects/{project_id}", { params: { path: { project_id: id } } })),
      create: (body) => call(() => client.POST("/projects", withBody(body))),
      putDocument: (id, { baseRevision, document }) =>
        call(() =>
          client.PUT("/projects/{project_id}/document", {
            params: { path: { project_id: id } },
            ...withBody({ base_revision: baseRevision, document }),
          }),
        ),
      versions: (id) =>
        call(() =>
          client.GET("/projects/{project_id}/snapshots", {
            params: { path: { project_id: id }, query: { limit: 200 } },
          }),
        ),
      version: (id, versionId) =>
        call(() =>
          client.GET("/projects/{project_id}/snapshots/{snapshot_id}", {
            params: { path: { project_id: id, snapshot_id: versionId } },
          }),
        ),
      keepVersion: (id, label) =>
        call(() =>
          client.POST("/projects/{project_id}/snapshots", {
            params: { path: { project_id: id } },
            body: { label, reason: "manual" },
          }),
        ),
    },
  };
}

const noServer: typeof fetch = async () => {
  throw new TypeError("No server has been chosen");
};
const base = apiBase();
/**
 * App-wide instance. In the browser, auth lives in HttpOnly cookies the page cannot read; the
 * desktop app keeps its refresh token in the system's credential store.
 */
export const api: Api = createApi({
  baseUrl: base ?? "https://no-server.invalid",
  ...(base === null && { fetch: noServer }),
  ...(localChosen() && { fetch: localFetch }),
  ...(isTauri() && { tokens: createDesktopTokens() }),
});

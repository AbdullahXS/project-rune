import createClient, { type Middleware } from "openapi-fetch";
import { createStore, type StoreApi } from "zustand/vanilla";
import { type ApiResult, networkError, toApiError } from "./errors.ts";
import type { components, paths } from "./schema";

export type User = components["schemas"]["UserOut"];
export type RemoteProjectSummary = components["schemas"]["ProjectSummary"];
export type RemoteProject = components["schemas"]["ProjectOut"];

/**
 * `unknown`: not yet checked (app just loaded). `signedOut` is a normal, first-class state.
 * Only a definitive rejection from the server moves us to `signedOut`; a network failure never does.
 */
export type SessionState =
  | { status: "unknown"; user: null }
  | { status: "signedOut"; user: null }
  | { status: "signedIn"; user: User };

const CSRF_HEADER = "X-Rune-CSRF";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
/** Calls that must never trigger the refresh-and-retry dance themselves. */
const NO_REFRESH = /\/auth\/(login|register|refresh|logout)$/;

export interface ApiOptions {
  /** `import.meta.env.VITE_API_URL ?? "/api"` in the app; absolute in tests. */
  baseUrl: string;
  fetch?: typeof fetch;
}

export interface Api {
  readonly session: StoreApi<SessionState>;
  /** Restore a session from the cookies, if any. Safe to call repeatedly. */
  restore(): Promise<void>;
  login(email: string, password: string): Promise<ApiResult<User>>;
  register(email: string, password: string, displayName: string): Promise<ApiResult<User>>;
  logout(): Promise<void>;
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
    ): Promise<ApiResult<{ revision: number; updated_at: string }>>;
  };
}

/**
 * POST /projects and PUT /projects/{id}/document read a raw body, so the generated schema has no
 * requestBody for them yet. This is the one place that bridges that gap; drop the cast once the
 * spec documents those bodies.
 */
const withBody = (body: unknown) => ({ body }) as { body?: never };

export function createApi(options: ApiOptions): Api {
  const baseUrl = options.baseUrl.replace(/\/$/, "");
  const rawFetch: typeof fetch = (input, init) => (options.fetch ?? globalThis.fetch)(input, init);
  const session = createStore<SessionState>(() => ({ status: "unknown", user: null }));
  const setUser = (user: User) => session.setState({ status: "signedIn", user }, true);
  const setSignedOut = () => session.setState({ status: "signedOut", user: null }, true);

  // Single-flight: concurrent 401s share one refresh round-trip (refresh tokens rotate; a second
  // parallel refresh would look like token reuse to the server).
  let refreshing: Promise<boolean> | undefined;
  const refresh = (): Promise<boolean> => {
    refreshing ??= (async () => {
      // A network failure here rejects on purpose: we keep the session state and let the caller
      // treat it as offline instead of signing the user out.
      const res = await rawFetch(`${baseUrl}/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: { [CSRF_HEADER]: "1" },
      });
      if (res.ok) {
        const body = (await res.json().catch(() => null)) as { user?: User } | null;
        if (body?.user) setUser(body.user);
        return true;
      }
      if (res.status >= 500) throw new Error(`Refresh failed (${res.status})`);
      setSignedOut();
      return false;
    })().finally(() => {
      refreshing = undefined;
    });
    return refreshing;
  };

  const authFetch = async (request: Request): Promise<Response> => {
    const retry = request.clone();
    const res = await rawFetch(request);
    if (res.status !== 401 || NO_REFRESH.test(new URL(request.url).pathname)) return res;
    if (!(await refresh())) return res;
    const second = await rawFetch(retry);
    if (second.status === 401) setSignedOut();
    return second;
  };

  const csrf: Middleware = {
    onRequest({ request }) {
      if (!SAFE_METHODS.has(request.method.toUpperCase())) request.headers.set(CSRF_HEADER, "1");
      return request;
    },
  };

  const client = createClient<paths>({ baseUrl, credentials: "include", fetch: authFetch });
  client.use(csrf);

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

  return {
    session,
    isSignedIn: () => session.getState().status === "signedIn",

    async restore() {
      const r = await call(() => client.GET("/auth/me"));
      if (r.ok) setUser(r.data);
      else if (r.error.kind === "unauthorized") setSignedOut();
      // Network/server trouble: stay `unknown`; the UI treats that like signed out but retains local work.
    },

    async login(email, password) {
      const r = await call(() =>
        client.POST("/auth/login", { body: { email, password, client: "web" } }),
      );
      if (!r.ok) return r;
      setUser(r.data.user);
      return { ok: true, data: r.data.user };
    },

    async register(email, password, displayName) {
      const r = await call(() =>
        client.POST("/auth/register", {
          body: { email, password, display_name: displayName },
        }),
      );
      if (!r.ok) return r;
      setUser(r.data.user);
      return { ok: true, data: r.data.user };
    },

    async logout() {
      await call(() => client.POST("/auth/logout", { body: { client: "web" } }));
      // Whatever the server said, this device is signed out.
      setSignedOut();
    },

    projects: {
      async list() {
        const items: RemoteProjectSummary[] = [];
        let cursor: string | undefined;
        for (let page = 0; page < 20; page++) {
          const r = await call(() =>
            client.GET("/projects", {
              params: { query: { limit: 100, ...(cursor && { cursor }) } },
            }),
          );
          if (!r.ok) return r;
          items.push(...r.data.items);
          if (!r.data.next_cursor) break;
          cursor = r.data.next_cursor;
        }
        return { ok: true, data: items };
      },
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
    },
  };
}

const rawBase = import.meta.env.VITE_API_URL;
/** App-wide instance. Never holds a secret: auth lives in HttpOnly cookies the page cannot read. */
export const api: Api = createApi({
  baseUrl: typeof rawBase === "string" && rawBase ? rawBase : "/api",
});

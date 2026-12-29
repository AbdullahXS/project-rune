import { describe, expect, it } from "vitest";
import { createApi } from "./client.ts";

const BASE = "http://api.test";
const USER = { id: "u1", email: "a@b.co", display_name: "A" };
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function setup(handler: (req: Request, calls: Request[]) => Response | Promise<Response>) {
  const calls: Request[] = [];
  const fetchMock = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    calls.push(req.clone());
    return handler(req, calls);
  }) as typeof fetch;
  return { api: createApi({ baseUrl: BASE, fetch: fetchMock }), calls };
}
const paths = (calls: Request[]) => calls.map((c) => `${c.method} ${new URL(c.url).pathname}`);

describe("api client", () => {
  it("sends the CSRF header on unsafe methods only, with credentials included", async () => {
    const { api, calls } = setup((req) =>
      new URL(req.url).pathname === "/auth/login"
        ? json(200, { user: USER, expires_in: 900 })
        : json(200, { items: [], next_cursor: null }),
    );
    await api.login("a@b.co", "correct horse");
    await api.projects.list();
    expect(calls[0]?.headers.get("x-rune-csrf")).toBe("1");
    expect(calls[0]?.credentials).toBe("include");
    expect(calls[1]?.headers.get("x-rune-csrf")).toBeNull();
    expect(api.session.getState()).toEqual({ status: "signedIn", user: USER });
  });

  it("registers with the invitation that brought somebody here, and without one", async () => {
    const { api, calls } = setup(() => json(201, { user: USER, expires_in: 900 }));
    await api.register("a@b.co", "correct horse", "A", "token");
    await api.register("a@b.co", "correct horse", "A");
    const plain = { email: "a@b.co", password: "correct horse", display_name: "A" };
    expect(await calls[0]?.json()).toEqual({ ...plain, invitation: "token" });
    expect(await calls[1]?.json()).toEqual(plain);
  });

  it("on 401 refreshes once and retries the original request", async () => {
    let refreshed = false;
    const { api, calls } = setup((req) => {
      const path = new URL(req.url).pathname;
      if (path === "/auth/refresh") {
        refreshed = true;
        return json(200, { user: USER, expires_in: 900 });
      }
      return refreshed ? json(200, { items: [], next_cursor: null }) : json(401, { error: {} });
    });
    const r = await api.projects.list();
    expect(r.ok).toBe(true);
    expect(paths(calls)).toEqual(["GET /projects", "POST /auth/refresh", "GET /projects"]);
    expect(calls[1]?.headers.get("x-rune-csrf")).toBe("1");
    expect(api.session.getState().status).toBe("signedIn");
  });

  it("shares a single in-flight refresh between concurrent 401s", async () => {
    let refreshed = false;
    const { api, calls } = setup(async (req) => {
      const path = new URL(req.url).pathname;
      if (path === "/auth/refresh") {
        await new Promise((r) => setTimeout(r, 20));
        refreshed = true;
        return json(200, { user: USER, expires_in: 900 });
      }
      return refreshed ? json(200, { items: [], next_cursor: null }) : json(401, { error: {} });
    });
    const results = await Promise.all([
      api.projects.list(),
      api.projects.list(),
      api.projects.list(),
    ]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(paths(calls).filter((p) => p === "POST /auth/refresh")).toHaveLength(1);
  });

  it("marks the session signed out when refresh is rejected, and does not loop", async () => {
    const { api, calls } = setup(() => json(401, { error: { code: "invalid_refresh_token" } }));
    const r = await api.projects.list();
    expect(r).toMatchObject({ ok: false, error: { kind: "unauthorized", status: 401 } });
    expect(api.session.getState().status).toBe("signedOut");
    expect(paths(calls)).toEqual(["GET /projects", "POST /auth/refresh"]);
  });

  it("does not try to refresh after a failed login", async () => {
    const { api, calls } = setup(() =>
      json(401, { error: { code: "invalid_credentials", message: "Invalid email or password" } }),
    );
    const r = await api.login("a@b.co", "wrong");
    expect(r).toMatchObject({
      ok: false,
      error: { kind: "unauthorized", code: "invalid_credentials" },
    });
    expect(calls).toHaveLength(1);
  });

  it("treats network failures as values and keeps the session state", async () => {
    const { api } = setup(() => {
      throw new TypeError("Failed to fetch");
    });
    await api.restore();
    expect(api.session.getState().status).toBe("unknown");
    expect(await api.projects.list()).toMatchObject({ ok: false, error: { kind: "network" } });
  });

  it("parses the 409 conflict envelope", async () => {
    const { api } = setup(() =>
      json(409, {
        error: {
          code: "revision_conflict",
          message: "The project has a newer revision",
          details: { current_revision: 5, base_revision: 3 },
        },
      }),
    );
    const r = await api.projects.putDocument("p", { baseRevision: 3, document: {} });
    expect(r).toMatchObject({
      ok: false,
      error: { kind: "conflict", code: "revision_conflict", details: { current_revision: 5 } },
    });
  });
});

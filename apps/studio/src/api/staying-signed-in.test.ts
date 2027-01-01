/** Two tabs, or two windows of the app, with one session; and a server that has no time. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApi } from "./client.ts";
import { createDesktopTokens } from "./desktop-tokens.ts";

const BASE = "http://api.test";
const USER = { id: "u1", email: "a@b.co", display_name: "A" };
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A server as strict as one before ADR-0055: a refresh token used twice ends the session. */
function server() {
  const state = { refresh: "r0", dead: false, refreshes: 0, busy: 0 };
  const valid = new Set<string>();
  /** What the tabs of one browser share. */
  const jar = { access: "old", refresh: "r0" };
  const answer = async (access: string, refresh: string, path: string) => {
    await pause(2);
    if (path !== "/auth/refresh")
      return valid.has(access) && !state.dead
        ? json(200, { items: [], next_cursor: null })
        : json(401, { error: { code: "invalid_token" } });
    if (state.busy > 0) {
      state.busy--;
      return json(429, { error: { code: "rate_limited", details: { retry_after: 30 } } });
    }
    state.refreshes++;
    if (refresh !== state.refresh) state.dead = true;
    if (state.dead) return json(401, { error: { code: "invalid_refresh_token" } });
    const next = `a${state.refreshes}`;
    valid.add(next);
    state.refresh = `r${state.refreshes}`;
    return json(200, {
      user: USER,
      expires_in: 900,
      access_token: next,
      refresh_token: state.refresh,
    });
  };
  const web = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const { access, refresh } = jar;
    const path = new URL(new Request(input, init).url).pathname;
    const res = await answer(access, refresh, path);
    if (path === "/auth/refresh" && res.ok) {
      const issued = await res.clone().json();
      Object.assign(jar, { access: issued.access_token, refresh: issued.refresh_token });
    }
    await pause(2); // the cookies are set before the page hears of it
    return res;
  }) as typeof fetch;
  const desktop = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const path = new URL(req.url).pathname;
    const access = req.headers.get("authorization")?.replace("Bearer ", "") ?? "";
    const body = path === "/auth/refresh" ? await req.json() : {};
    return answer(access, body.refresh_token ?? "", path);
  }) as typeof fetch;
  return { state, web, desktop, timePasses: () => valid.clear() };
}

/** Locks as the browser has them: by name, first come, first served. */
function browserLocks() {
  const last = new Map<string, Promise<unknown>>();
  return {
    request: (name: string, _options: unknown, work: () => Promise<unknown>) => {
      const run = (last.get(name) ?? Promise.resolve()).then(work, work);
      last.set(name, run);
      return run;
    },
  };
}

describe("staying signed in", () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => kept.set(k, v),
    });
    vi.stubGlobal("navigator", { locks: browserLocks() });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("two tabs renew one after the other, and the second uses what the first got", async () => {
    const { state, web } = server();
    const tabs = [1, 2, 3].map(() => createApi({ baseUrl: BASE, fetch: web }));
    const lists = await Promise.all(tabs.map((t) => t.projects.list()));
    expect(lists.map((l) => l.ok)).toEqual([true, true, true]);
    expect(state).toMatchObject({ dead: false, refreshes: 1 });
    expect(tabs.map((t) => t.session.getState().status)).not.toContain("signedOut");
  });

  it("asks for itself when what another tab got has run out as well", async () => {
    const { state, web, timePasses } = server();
    const [one, two] = [1, 2].map(() => createApi({ baseUrl: BASE, fetch: web }));
    await one?.projects.list();
    await pause(3);
    timePasses();
    expect((await two?.projects.list())?.ok).toBe(true);
    expect(state).toMatchObject({ dead: false, refreshes: 2 });
  });

  it("asks for itself when the time another tab left lies ahead, as after a clock set back", async () => {
    const { state, web } = server();
    localStorage.setItem("rune.session-renewed", String(Date.now() + 3_600_000));
    const asked = vi.fn(web);
    asked.mockImplementation((...args) => {
      if (asked.mock.calls.length > 10) throw new Error("asks without end");
      return web(...args);
    });
    expect((await createApi({ baseUrl: BASE, fetch: asked }).projects.list()).ok).toBe(true);
    expect(state).toMatchObject({ dead: false, refreshes: 1 });
  });

  it("two windows of the app read the token the other has stored", async () => {
    const { state, desktop } = server();
    let stored: string | null = "r0";
    const call = async (command: string, args: Record<string, unknown>) => {
      await pause(1);
      if (command === "secret_set") stored = args.value as string;
      if (command === "secret_delete") stored = null;
      return stored;
    };
    const windows = [1, 2].map(() =>
      createApi({ baseUrl: BASE, fetch: desktop, tokens: createDesktopTokens(call) }),
    );
    const lists = await Promise.all(windows.map((w) => w.projects.list()));
    expect(lists.map((l) => l.ok)).toEqual([true, true]);
    expect(state.dead).toBe(false);
    expect(stored).toBe(state.refresh);
  });

  it("goes ahead without a turn where the browser cannot give one, or it never comes", async () => {
    const { web, timePasses } = server();
    vi.stubGlobal("navigator", {});
    expect((await createApi({ baseUrl: BASE, fetch: web }).projects.list()).ok).toBe(true);
    timePasses();
    const never = vi.fn(() => Promise.reject(new DOMException("too long", "TimeoutError")));
    vi.stubGlobal("navigator", { locks: { request: never } });
    expect((await createApi({ baseUrl: BASE, fetch: web }).projects.list()).ok).toBe(true);
    expect(never).toHaveBeenCalled();
  });

  it("keeps the session and the stored token when the server has no time", async () => {
    const { state, desktop } = server();
    state.busy = 1;
    const store = vi.fn(async (command: string, _args: Record<string, unknown>) =>
      command === "secret_get" ? "r0" : null,
    );
    const api = createApi({
      baseUrl: BASE,
      fetch: desktop,
      tokens: createDesktopTokens(store),
    });
    const refused = await api.projects.list();
    expect(!refused.ok && refused.error.kind).toBe("network");
    expect(api.session.getState().status).toBe("unknown");
    expect(store.mock.calls.map(([command]) => command)).not.toContain("secret_delete");
    expect((await api.projects.list()).ok).toBe(true);
    expect(api.session.getState().status).toBe("signedIn");
  });

  it("signs out when the server says that the session is over", async () => {
    const { state, web } = server();
    state.dead = true;
    const api = createApi({ baseUrl: BASE, fetch: web });
    expect((await api.projects.list()).ok).toBe(false);
    expect(api.session.getState().status).toBe("signedOut");
    expect(state.refreshes).toBe(1);
  });
});

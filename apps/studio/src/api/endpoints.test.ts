import { describe, expect, it } from "vitest";
import { createApi } from "./client.ts";
import { createEndpoints } from "./endpoints.ts";
import { toApiError } from "./errors.ts";
import { errorMessage } from "./messages.ts";
import type { TokenStrategy } from "./tokens.ts";
import type { SendForm } from "./upload.ts";

const BASE = "http://api.test";
const USER = { id: "u1", email: "a@b.co", display_name: "A" };
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const err = (status: number, code: string, details?: unknown) =>
  json(status, { error: { code, message: code, details } });

type Handler = (req: Request) => Response | Promise<Response>;

function setup(handler: Handler, extra: { sendForm?: SendForm; tokens?: TokenStrategy } = {}) {
  const seen: Request[] = [];
  const api = createApi({
    baseUrl: BASE,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      seen.push(req.clone());
      return handler(req);
    }) as typeof fetch,
    ...extra,
  });
  return { api, endpoints: createEndpoints(api), seen };
}

describe("endpoints", () => {
  it("adds the CSRF header to writes only and fills the path", async () => {
    const { endpoints, seen } = setup((req) =>
      req.method === "GET" ? json(200, []) : json(201, { id: "c1" }),
    );
    await endpoints.clients.list("o1");
    await endpoints.clients.create("o1", { name: "Acme" });
    expect(seen.map((r) => [r.method, new URL(r.url).pathname])).toEqual([
      ["GET", "/orgs/o1/clients"],
      ["POST", "/orgs/o1/clients"],
    ]);
    expect(seen[0]?.headers.get("x-rune-csrf")).toBeNull();
    expect(seen[1]?.headers.get("x-rune-csrf")).toBe("1");
  });

  it("sends repeated tag parameters and the cursor for resource search", async () => {
    const { endpoints, seen } = setup(() => json(200, { items: [], next_cursor: null }));
    await endpoints.resources.search("o1", { q: "logo", tag: ["a", "b"], cursor: "xyz" });
    const url = new URL(seen[0]?.url ?? "");
    expect(url.searchParams.getAll("tag")).toEqual(["a", "b"]);
    expect(url.searchParams.get("cursor")).toBe("xyz");
  });

  it("treats 204 as success", async () => {
    const { endpoints } = setup(() => new Response(null, { status: 204 }));
    expect((await endpoints.orgs.leave("o1")).ok).toBe(true);
  });

  it("uploads multipart fields and retries once after refreshing the session", async () => {
    const sent: { url: string; form: FormData; headers: Record<string, string> }[] = [];
    const sendForm: SendForm = async (url, form, headers) => {
      sent.push({ url, form, headers });
      return sent.length === 1
        ? { status: 401, body: {} }
        : { status: 201, body: { id: "r1", duplicate_of: [] } };
    };
    const { endpoints, seen } = setup(() => json(200, { user: USER, expires_in: 900 }), {
      sendForm,
    });
    const file = new File(["x"], "logo.png", { type: "image/png" });
    const r = await endpoints.resources.upload("o1", file, {
      tags: ["brand", "print"],
      folder_id: null,
      license: "CC0",
    });
    expect(r.ok && r.data.id).toBe("r1");
    expect(sent).toHaveLength(2);
    expect(seen.map((q) => new URL(q.url).pathname)).toEqual(["/auth/refresh"]);
    const form = sent[1]?.form as FormData;
    expect(form.get("tags")).toBe("brand,print");
    expect(form.get("license")).toBe("CC0");
    expect(form.has("folder_id")).toBe(false);
    expect((form.get("file") as File).name).toBe("logo.png");
    expect(sent[1]?.headers["X-Rune-CSRF"]).toBe("1");
  });

  it("reports upload refusals and dropped connections as values", async () => {
    const refused = setup(() => err(500, "x"), {
      sendForm: async () => ({ status: 415, body: { error: { code: "unsupported_type" } } }),
    });
    const file = new File(["x"], "a.exe");
    const r = await refused.endpoints.resources.upload("o1", file, {});
    expect(!r.ok && errorMessage(r.error)).toBe("That file type isn't allowed.");
    const offline = setup(() => err(500, "x"), {
      sendForm: async () => {
        throw new TypeError("Network request failed");
      },
    });
    const gone = await offline.endpoints.resources.upload("o1", file, {});
    expect(!gone.ok && gone.error.kind).toBe("network");
  });
});

describe("sign-in", () => {
  it("surfaces mfa_required with its token, then signs in with the code", async () => {
    const { api, seen } = setup((req) =>
      new URL(req.url).pathname === "/auth/login"
        ? err(401, "mfa_required", { mfa_token: "t".repeat(30) })
        : json(200, { user: USER, expires_in: 900 }),
    );
    const first = await api.login("a@b.co", "password password");
    expect(!first.ok && first.error.code).toBe("mfa_required");
    const second = await api.verifyMfa("t".repeat(30), "123456");
    expect(second.ok).toBe(true);
    expect(api.isSignedIn()).toBe(true);
    // Neither call may trigger the refresh dance.
    expect(seen.map((r) => new URL(r.url).pathname)).toEqual(["/auth/login", "/auth/mfa/verify"]);
  });

  it("lets a token strategy replace cookies", async () => {
    const stored: string[] = [];
    const tokens: TokenStrategy = {
      client: "desktop",
      credentials: "omit",
      headers: async () => ({ authorization: `Bearer ${stored.at(-1) ?? "none"}` }),
      refreshBody: async () => ({ client: "desktop", refresh_token: "r1" }),
      accept: async (issued) => void stored.push(issued.access_token ?? ""),
      clear: async () => void stored.splice(0),
    };
    let calls = 0;
    const { api, endpoints, seen } = setup(
      async (req) => {
        const path = new URL(req.url).pathname;
        if (path === "/auth/login") return json(200, { user: USER, access_token: "a1" });
        if (path === "/auth/refresh") return json(200, { user: USER, access_token: "a2" });
        return calls++ === 0 ? err(401, "invalid_token") : json(200, []);
      },
      { tokens },
    );
    await api.login("a@b.co", "password password");
    expect(await seen[0]?.json()).toMatchObject({ client: "desktop" });
    expect((await endpoints.orgs.list()).ok).toBe(true);
    expect(seen.map((r) => r.headers.get("authorization")).slice(1)).toEqual([
      "Bearer a1",
      "Bearer a1",
      "Bearer a2",
    ]);
    expect(await seen[2]?.json()).toEqual({ client: "desktop", refresh_token: "r1" });
    expect(seen[1]?.headers.get("x-rune-csrf")).toBeNull();
  });
});

describe("error messages", () => {
  it("is specific per code and falls back by status", () => {
    const of = (status: number, code: string) =>
      errorMessage(toApiError(status, { error: { code, message: "server text" } }));
    expect(of(409, "last_owner")).toMatch(/at least one active owner/);
    expect(of(409, "sole_owner")).toMatch(/only owner/);
    expect(of(410, "invitation_unavailable")).toMatch(/expired/);
    expect(of(403, "something_new")).toBe("Your role doesn't allow this.");
    expect(of(503, "boom")).toMatch(/server had a problem/);
    expect(
      errorMessage(
        toApiError(422, {
          error: {
            code: "validation_error",
            details: [{ loc: ["body", "contact_email"], msg: "value is not a valid email" }],
          },
        }),
      ),
    ).toBe("Check contact email: value is not a valid email.");
  });

  it("says how long to wait, and how much one account may keep", () => {
    const of = (status: number, code: string, details: unknown) =>
      errorMessage(toApiError(status, { error: { code, message: "server text", details } }));
    expect(of(429, "rate_limited", { retry_after: 30 })).toMatch(/Wait a minute,/);
    expect(of(429, "rate_limited", { retry_after: 280 })).toMatch(/Wait 5 minutes,/);
    expect(of(429, "rate_limited", null)).toMatch(/Wait a minute,/);
    expect(of(402, "storage_full", { used: 9, max: 5 * 1024 ** 3 })).toMatch(/limit is 5120 MB\./);
  });
});

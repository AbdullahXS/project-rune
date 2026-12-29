import { createHash, createHmac } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { coloursIn, offBrand, parsePalette } from "../examples/brand-colours/check.ts";
import { csv, dueJobs } from "../examples/jobs-due/report.ts";
import { connect, type FrameWindow } from "../src/bridge.ts";
import type { Job } from "../src/client.ts";
import { createHost, defaultFrameUrl, type Frame, type Grant } from "../src/host.ts";
import { scopeFor } from "../src/permissions.ts";
import { verifyWebhook } from "../src/webhooks.ts";

type Listener = (event: MessageEvent) => void;

/** A host page and one sandboxed frame, joined the way a browser joins them. */
function page() {
  const host = new Set<Listener>();
  const inside = new Set<Listener>();
  const deliver = (to: Set<Listener>, data: unknown, source: unknown, ports: unknown[] = []) =>
    queueMicrotask(() => {
      for (const listener of to) listener({ data, source, ports } as unknown as MessageEvent);
    });
  const hostSide = {
    postMessage: (message: unknown) => deliver(host, message, frameSide),
  };
  const frameSide = {
    postMessage: (message: unknown, _origin: string, ports: unknown[]) =>
      deliver(inside, message, hostSide, ports),
  };
  const frame: FrameWindow = {
    parent: hostSide,
    addEventListener: (_, listener) => inside.add(listener),
    removeEventListener: (_, listener) => inside.delete(listener),
  };
  const window = {
    addEventListener: (_: "message", listener: Listener) => host.add(listener),
    removeEventListener: (_: "message", listener: Listener) => host.delete(listener),
  };
  return { frame, window, frameSide, host, deliver };
}

const grant = (permissions: string[]): Grant => ({
  token: "secret-token",
  expires_at: new Date(Date.now() + 300_000).toISOString(),
  permissions,
  config: { days: 3 },
});

let disconnect = () => {};
afterEach(() => disconnect());

const HTML = "<p>extension</p>";
const hash = createHash("sha256").update(HTML).digest("hex");

function start(permissions: string[], status = 200, sha256 = hash) {
  const world = page();
  const requests: { url: string; init: RequestInit }[] = [];
  const downloads: string[] = [];
  const errors: string[] = [];
  const attributes: Record<string, string> = {};
  const loads = new Set<() => void>();
  const loaded: unknown[] = [];
  const iframe: Frame = {
    contentWindow: world.frameSide,
    src: "",
    setAttribute: (name, value) => {
      attributes[name] = value;
    },
    removeAttribute: () => {},
    addEventListener: (_, listener) => loads.add(listener),
    removeEventListener: (_, listener) => loads.delete(listener),
  };
  // Stands in for the frame page: it takes the package from its parent.
  world.frame.addEventListener("message", (event) => {
    const data = event.data as { type?: string; html?: string };
    if (data.type === "load") loaded.push(data.html);
  });
  disconnect = createHost({
    window: world.window,
    iframe,
    package: { html: HTML, sha256 },
    frameUrl: "/extension-frame.html",
    apiBase: "https://api.example.com",
    getGrant: async () => grant(permissions),
    onToast: () => {},
    onDownload: (name) => downloads.push(name),
    onError: (error) => errors.push(error.code),
    fetcher: (async (url: URL, init: RequestInit) => {
      requests.push({ url: String(url), init });
      return new Response(JSON.stringify({ items: [], next_cursor: null }), { status });
    }) as unknown as typeof fetch,
  });
  const ready = async () => {
    world.frame.parent.postMessage({ channel: "rune-extension", type: "ready" }, "*");
    await new Promise((resolve) => setTimeout(resolve, 20));
  };
  const load = () => {
    for (const listener of [...loads]) listener();
  };
  return { ...world, iframe, requests, downloads, errors, attributes, loaded, ready, load };
}

describe("bridge", () => {
  it("calls the API through the host without ever seeing the token", async () => {
    const world = start(["jobs:read"]);
    await world.ready();
    const rune = await connect(world.frame);
    expect(rune.config).toEqual({ days: 3 });
    expect(JSON.stringify(rune)).not.toContain("secret-token");
    await rune.api.jobs.list({ limit: 5 });
    expect(world.requests[0]?.url).toBe("https://api.example.com/v1/jobs?limit=5");
    expect(world.requests[0]?.init.credentials).toBe("omit");
    await rune.download("../../evil.csv", "text/csv", "a");
    expect(world.downloads).toEqual(["_.._evil.csv"]);
    await expect(rune.download("x.html", "text/html", "a")).rejects.toThrow();
  });

  it("refuses calls outside the permissions, on both sides", async () => {
    const world = start(["jobs:read"]);
    await world.ready();
    const rune = await connect(world.frame);
    await expect(rune.api.projects.list()).rejects.toMatchObject({ code: "missing_scope" });
    await expect(rune.api.jobs.create({ workspace_id: "w", title: "t" })).rejects.toMatchObject({
      code: "missing_scope",
    });
    expect(world.requests).toEqual([]);
  });

  it("ignores a hello from any other window", async () => {
    const world = start(["jobs:read"]);
    world.deliver(world.host, { channel: "rune-extension", type: "hello", versions: [1] }, {});
    await world.ready();
    const rune = await connect(world.frame);
    expect(rune.permissions).toEqual(["jobs:read"]);
  });

  it("sends the package only when it matches its hash, sandboxed with scripts alone", async () => {
    const good = start([]);
    await good.ready();
    expect(good.loaded).toEqual([HTML]);
    expect(good.attributes).toEqual({ sandbox: "allow-scripts", referrerpolicy: "no-referrer" });
    disconnect();
    const bad = start([], 200, "0".repeat(64));
    await bad.ready();
    expect(bad.loaded).toEqual([]);
    expect(bad.errors).toEqual(["integrity"]);
  });

  it("cuts off a frame that reloads or navigates", async () => {
    const reloaded = start([]);
    await reloaded.ready();
    await reloaded.ready();
    expect(reloaded.errors).toEqual(["navigated"]);
    const moved = start([]);
    moved.load();
    moved.load();
    expect(moved.errors).toEqual([]);
    moved.load();
    expect(moved.errors).toEqual(["navigated"]);
  });

  it("finds the frame page on the web and in the desktop app", () => {
    expect(defaultFrameUrl(false)).toBe("/extension-frame.html");
    expect(defaultFrameUrl(true, "Windows NT")).toBe(
      "http://rune-ext.localhost/extension-frame.html",
    );
    expect(defaultFrameUrl(true, "Linux; Android 15")).toBe(
      "http://rune-ext.localhost/extension-frame.html",
    );
    expect(defaultFrameUrl(true, "iPhone")).toBe("rune-ext://localhost/extension-frame.html");
    expect(defaultFrameUrl(true, "Macintosh")).toBe("rune-ext://localhost/extension-frame.html");
  });

  it("accepts only plain /v1 paths", () => {
    for (const path of ["/orgs/1", "/v1/jobs/../../orgs", "/v1//evil.example", "/v1/%2e%2e/x"]) {
      expect(scopeFor("GET", path)).toBeUndefined();
    }
    expect(scopeFor("POST", "/v1/reviews")).toBeUndefined();
    expect(scopeFor("GET", "/v1/me")).toBeNull();
    expect(scopeFor("GET", "/v1/workspaces")).toBe("workspaces:read");
    expect(scopeFor("POST", "/v1/workspaces")).toBeUndefined();
    expect(scopeFor("PUT", "/v1/projects/abc/document")).toBe("projects:write");
  });
});

describe("webhook signatures", () => {
  const sign = (secret: string, t: number, body: string) =>
    createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");

  it("accepts a fresh signature from either secret and nothing else", async () => {
    const t = 1_800_000_000;
    const header = `t=${t},v1=${sign("new", t, "{}")},v1=${sign("old", t, "{}")}`;
    const now = t * 1000;
    expect(await verifyWebhook("new", header, "{}", { now })).toBe(true);
    expect(await verifyWebhook("old", header, "{}", { now })).toBe(true);
    expect(await verifyWebhook("other", header, "{}", { now })).toBe(false);
    expect(await verifyWebhook("new", header, "{ }", { now })).toBe(false);
    expect(await verifyWebhook("new", header, "{}", { now: now + 600_000 })).toBe(false);
  });
});

describe("examples", () => {
  it("finds off-brand colours and suggests the closest", () => {
    const doc = { pages: [{ fill: "#FFF", stroke: "#0a0a0b", text: "#ff0000", name: "Home" }] };
    expect([...coloursIn(doc).keys()]).toEqual(["#ffffff", "#0a0a0b", "#ff0000"]);
    const found = offBrand(doc, parsePalette("#fff, #000000, nonsense"));
    expect(found.map((f) => [f.colour, f.suggestion])).toEqual([
      ["#0a0a0b", "#000000"],
      ["#ff0000", "#000000"],
    ]);
  });

  it("reports due jobs as a spreadsheet-safe CSV", () => {
    const job = (title: string, due: string, status = "backlog") =>
      ({ title, due_date: due, status, priority: "normal" }) as Job;
    const jobs = [job("Later", "2027-03-01"), job("=SUM(A1)", "2026-12-01")];
    jobs.push(job("Done", "2026-12-01", "delivered"));
    const due = dueJobs(jobs, "2026-12-23", 14);
    expect(due.map((j) => j.title)).toEqual(["=SUM(A1)"]);
    expect(csv(due, "2026-12-23")).toContain(
      `"'=SUM(A1)","backlog","normal","2026-12-01","overdue"`,
    );
  });
});

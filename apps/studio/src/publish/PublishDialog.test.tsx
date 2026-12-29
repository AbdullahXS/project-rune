import { createDocument, sequentialIds } from "@rune/document";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorStoreContext } from "../editor/store-context.tsx";
import { createEditorStore } from "../store/editor-store.ts";
import { PublishDialog } from "./PublishDialog.tsx";

const server = vi.hoisted(() => ({
  configured: true,
  signedIn: true,
  remoteId: "r1" as string | undefined,
  site: null as unknown,
  calls: [] as string[],
  sent: [] as { name: string; password: string; indexable: boolean }[],
  full: false,
}));

vi.mock("./api.ts", async (original) => {
  const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });
  const status = () => ok({ configured: true, site: server.site });
  return {
    refusal: (await original<typeof import("./api.ts")>()).refusal,
    publishing: {
      configured: () => ok(server.configured),
      status,
      unpublish: () => {
        server.calls.push("unpublish");
        return status();
      },
      restore: (_: string, number: number) => {
        server.calls.push(`restore ${number}`);
        return status();
      },
      removeVersion: (_: string, number: number) => {
        server.calls.push(`delete ${number}`);
        return status();
      },
      change: (_: string, change: object) => {
        server.site = { ...(server.site as object), ...change };
        return status();
      },
      publish: (_: string, site: (typeof server.sent)[number]) => {
        server.sent.push(site);
        return status();
      },
      messages: () => ok({ total: 1, full: server.full, keep_days: 90, messages: [] }),
    },
  };
});
vi.mock("./build.ts", () => ({
  buildSite: async () => ({ archive: new Blob(), home: "index.html", warnings: [] }),
}));
vi.mock("../sync/hooks.ts", () => ({
  useSession: () => ({ status: server.signedIn ? "signedIn" : "signedOut" }),
}));
vi.mock("../platform/index.ts", async (original) => ({
  ...(await original<object>()),
  getPlatform: () => ({
    projects: {
      getSummary: async () => ({
        cloud: server.remoteId ? { remoteId: server.remoteId } : undefined,
      }),
    },
  }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { CSS?: unknown }).CSS ??= { escape: (v: string) => v, supports: () => false };

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  Object.assign(server, {
    configured: true,
    signedIn: true,
    remoteId: "r1",
    site: null,
    calls: [],
    sent: [],
    full: false,
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

async function open() {
  const store = createEditorStore({
    doc: createDocument({ name: "T", kind: "website", ids: sequentialIds() }),
    save: async () => {},
  });
  act(() =>
    root.render(
      <EditorStoreContext.Provider value={store}>
        <PublishDialog onClose={() => {}} />
      </EditorStoreContext.Provider>,
    ),
  );
  await act(() => new Promise((r) => setTimeout(r, 30)));
}
const text = () => document.body.textContent ?? "";
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (b) => b.getAttribute("aria-label") === name || b.textContent === name,
  );
const click = async (name: string) => {
  const found = button(name);
  if (!found) throw new Error(`No button ${name}`);
  await act(async () => found.click());
};

const field = (label: string) => {
  const found = [...document.querySelectorAll("label")].find((l) => l.textContent === label);
  return document.getElementById(found?.htmlFor ?? "") as HTMLInputElement;
};
const type = (label: string, value: string) =>
  act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    set?.call(field(label), value);
    field(label).dispatchEvent(new Event("input", { bubbles: true }));
  });

const version = (number: number, live: boolean, before_repair = false) => ({
  before_repair,
  number,
  live,
  bytes: 1,
  created_at: "2026-12-01T10:00:00Z",
  created_by: "Ada",
});

describe("publish dialog", () => {
  it("says Not set up, and offers nothing, without a publishing address", async () => {
    server.configured = false;
    server.signedIn = false;
    await open();
    expect(text()).toContain("Not set up");
    expect(button("Publish")).toBeUndefined();
    expect(button("Sign in")).toBeUndefined();
  });

  it("asks for what is missing first: signing in, then the cloud copy", async () => {
    server.signedIn = false;
    await open();
    expect(button("Sign in")).toBeDefined();
    act(() => root.unmount());
    document.body.innerHTML = "";
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    server.signedIn = true;
    server.remoteId = undefined;
    await open();
    expect(button("Upload to cloud")).toBeDefined();
  });

  it("shows where a site is, restores a version and unpublishes only when confirmed", async () => {
    server.site = {
      name: "my-site",
      address: "http://sites.test/my-site/",
      state: "up",
      password: false,
      indexable: false,
      published_at: "2026-12-02T10:00:00Z",
      published_by: "Ada",
      unpublished_at: null,
      unpublished_by: "",
      reports: 2,
      versions: [version(2, true), version(1, false)],
    };
    await open();
    expect(document.querySelector("a")?.getAttribute("href")).toBe("http://sites.test/my-site/");
    expect(text()).toContain("Reported 2 times");
    expect(button("Publish again")).toBeDefined();
    await click("Restore version 1");
    await click("Unpublish");
    expect(server.calls).toEqual(["restore 1"]);
    await click("Confirm unpublish");
    expect(server.calls).toEqual(["restore 1", "unpublish"]);
  });

  it("warns of versions from an older Rune, and deletes one only when confirmed", async () => {
    const site = {
      name: "my-site",
      address: "http://sites.test/my-site/",
      state: "up",
      password: false,
      indexable: false,
      published_at: "2026-12-02T10:00:00Z",
      published_by: "Ada",
      unpublished_at: null,
      unpublished_by: "",
      reports: 0,
    };
    server.site = { ...site, versions: [version(3, true, true), version(2, false, true)] };
    await open();
    expect(document.querySelector(".publish-note")?.textContent).toContain("Publish again");
    await click("Restore version 2");
    expect(text()).toContain("Cropped pictures in it may still contain their hidden parts");
    await click("Restore anyway");
    await click("Restore version 2");
    await click("Publish again instead");
    await act(() => new Promise((r) => setTimeout(r, 30)));
    expect(server.sent).toHaveLength(1);
    await click("Delete version 2");
    expect(server.calls).toEqual(["restore 2"]);
    await click("Delete version");
    expect(server.calls).toEqual(["restore 2", "delete 2"]);
    expect(button("Delete version 3")).toBeUndefined();
  });

  it("keeps what was typed until it has been sent", async () => {
    server.site = {
      name: "my-site",
      address: "http://sites.test/my-site/",
      state: "up",
      password: false,
      indexable: true,
      published_at: "2026-12-02T10:00:00Z",
      published_by: "Ada",
      unpublished_at: null,
      unpublished_by: "",
      reports: 0,
      versions: [version(1, true)],
    };
    await open();
    await type("Address", "new-name");
    await type("Password", "open sesame");
    await act(async () =>
      document.querySelector<HTMLInputElement>(".publish-check input")?.click(),
    );
    expect(field("Address").value).toBe("new-name");
    expect(field("Password").value).toBe("open sesame");
    await click("Publish again");
    await act(() => new Promise((r) => setTimeout(r, 30)));
    expect(server.sent).toEqual([
      expect.objectContaining({ name: "new-name", password: "open sesame", indexable: false }),
    ]);
    // Sent: the fields show what the server answered.
    expect(field("Address").value).toBe("my-site");
    expect(field("Password").value).toBe("");
  });

  it("says when the box of messages is full", async () => {
    server.site = { name: "x-y", state: "up", reports: 0, versions: [] };
    await open();
    await click("Messages");
    expect(text()).toContain("Export CSV");
    expect(text()).not.toContain("Full");
    act(() => root.unmount());
    root = createRoot(host);
    server.full = true;
    await open();
    await click("Messages");
    expect(text()).toContain("Full: new messages are refused until you delete some");
  });

  it("offers no way to publish a site the operator took down", async () => {
    server.site = {
      name: "x-y",
      address: "http://sites.test/x-y/",
      state: "blocked",
      password: false,
      indexable: false,
      published_at: null,
      published_by: "",
      unpublished_at: null,
      unpublished_by: "",
      reports: 0,
      versions: [version(1, true)],
    };
    await open();
    expect(text()).toContain("Taken down");
    expect(button("Publish again")).toBeUndefined();
    expect(button("Restore version 1")).toBeUndefined();
  });
});

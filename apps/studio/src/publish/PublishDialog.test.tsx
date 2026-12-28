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
      change: () => status(),
      publish: () => status(),
    },
  };
});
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

const version = (number: number, live: boolean) => ({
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

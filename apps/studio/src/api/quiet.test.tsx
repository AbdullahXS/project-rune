/**
 * As people get the app, nothing in it speaks of a server, and nothing is asked of one (ADR-0060).
 * A new command, panel, menu entry or setting that needs a server fails here until it says so with
 * `offersServer`, `hasWorkspace` or `reachesOthers`.
 */
import "fake-indexeddb/auto";
import { createDocument, sequentialIds } from "@rune/document";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../app/App.tsx";
import { start } from "../app/start.tsx";
import { commandList } from "../editor/canvas/CommandMenu.tsx";
import { allPanels } from "../editor/extensions.ts";
import { isSubmenu, MENUS, type MenuHost, menuSections } from "../editor/menubar/menus.ts";
import { Settings } from "../engine/Settings.tsx";
import { entriesOf } from "../entries/index.ts";
import { addEntry } from "../entries/testing.ts";
import { newsFor, parseChangelog } from "../features/about/version.ts";
import { AccountMenu } from "../features/auth/AccountMenu.tsx";
import { SERVER_WORDS } from "../help/words.ts";
import { getPlatform } from "../platform/index.ts";
import { createEditorStore } from "../store/editor-store.ts";
import { api } from "./client.ts";

const tauri = vi.hoisted(() => ({ on: false }));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  isTauri: () => tauri.on,
}));
// Its pictures are drawn in frames, which jsdom does not have.
vi.mock("../features/projects/FrameThumb.tsx", () => ({ FrameThumb: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { CSS?: unknown }).CSS ??= { escape: (v: string) => v, supports: () => false };

let root: Root;
let place: HTMLElement;
const asked: string[] = [];
const restore = vi.spyOn(api, "restore");

beforeEach(() => {
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", Observer);
  vi.stubGlobal("IntersectionObserver", Observer);
  vi.stubGlobal("fetch", async (to: RequestInfo | URL) => {
    asked.push(to instanceof Request ? to.url : String(to));
    throw new TypeError("No network in this test");
  });
  vi.stubEnv("VITE_RUNE_SERVER", undefined);
  vi.stubEnv("VITE_API_URL", undefined);
  restore.mockReset().mockResolvedValue(undefined);
  tauri.on = false;
  asked.length = 0;
  localStorage.clear();
  window.location.hash = "#/";
  place = document.createElement("div");
  document.body.append(place);
  root = createRoot(place);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const settle = () => act(() => new Promise((r) => setTimeout(r, 50)));
async function show(ui: ReactNode) {
  act(() => root.render(ui));
  await settle();
}
/** All words on the screen, and the names of what shows a picture only. */
const words = () =>
  [
    document.body.textContent ?? "",
    ...[...document.querySelectorAll("[aria-label], [title], [placeholder]")].flatMap((el) =>
      ["aria-label", "title", "placeholder"].map((name) => el.getAttribute(name) ?? ""),
    ),
  ].join("\n");
const press = async (name: string) => {
  const all = [...document.querySelectorAll<HTMLElement>("button, [role=menuitem]")];
  const found = all.find((b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name);
  if (!found) throw new Error(`No ${name} in: ${words()}`);
  act(() => found.click());
  await settle();
};

/** Working with others, which a single word can stand for in a list. */
const TOGETHER = /^(?:share|invite|comments?|reviews?|team|contact form|account)\b/i;

/** Every name in the lists of the editor, on a page of a website. */
function names(): string[] {
  const store = createEditorStore({
    doc: createDocument({ name: "T", kind: "website", ids: sequentialIds() }),
    save: async () => {},
  });
  const nothing = () => {};
  const host: MenuHost = {
    panels: allPanels(),
    dark: true,
    signedIn: false,
    toggleTheme: nothing,
    back: nothing,
    exportProject: nothing,
    exportRune: nothing,
    publish: nothing,
    about: nothing,
    settings: nothing,
    errorLog: nothing,
    account: nothing,
  };
  return [
    ...MENUS.flatMap(({ id }) => menuSections(id, store, host).flat()).flatMap((entry) =>
      isSubmenu(entry) ? [entry.label, ...entry.items.map((i) => i.label)] : [entry.label],
    ),
    ...commandList(store).map((c) => c.label),
    ...allPanels().map((p) => p.title),
    ...entriesOf("settings").map((s) => s.title),
    ...entriesOf("start").map((s) => s.label),
    ...entriesOf("newProject").map((s) => s.label),
    ...entriesOf("insert").map((s) => s.label),
  ];
}
const speaking = () => names().filter((n) => SERVER_WORDS.test(n) || TOGETHER.test(n));

describe("the lists of menus, commands, panels and settings", () => {
  it("name nothing that needs a server", () => {
    expect(names().length).toBeGreaterThan(60);
    expect(speaking()).toEqual([]);
  });

  it("name it in a build for a server: it is hidden, not gone", () => {
    vi.stubEnv("VITE_RUNE_SERVER", "1");
    expect(speaking()).toEqual(
      expect.arrayContaining([
        "Sign in…",
        "Publish…",
        "Contact form",
        "Comment…",
        "Share with your team…",
        "Comments",
        "Share",
      ]),
    );
  });

  it("are not let through when a track forgets to say so", () => {
    const run = () => {};
    const added = { id: "x", label: "Send to your server…", icon: () => null, menu: "file", run };
    const undo = addEntry("output", { commands: [added] } as never);
    expect(speaking()).toContain("Send to your server…");
    undo();
  });
});

describe("the app as people open it", () => {
  it.each([
    "#/",
    "#/b/",
    "#/b/acme/home",
    "#/invite?token=abc",
    "#/reset-password?token=abc",
    "#/verify-email?token=abc",
    "#/forgot-password",
  ])("shows the start page at %s and asks nothing", async (hash) => {
    window.location.hash = hash;
    await show(<App />);
    await vi.waitFor(() => expect(words()).toContain("New project"));
    await press("More");
    expect(words()).toContain("Error log");
    expect(words()).not.toMatch(SERVER_WORDS);
    expect(restore).not.toHaveBeenCalled();
    expect(asked.filter((url) => new URL(url, "http://here").pathname.startsWith("/api"))).toEqual(
      [],
    );
  });

  it("has no setting for a server", async () => {
    await show(<Settings onClose={() => {}} />);
    expect(words()).toContain("Quality checks");
    expect(words()).not.toMatch(SERVER_WORDS);
  });

  it("tells no news of a server, and all of them where there is one", () => {
    const all = parseChangelog(
      "## [1.0.0]\n**Publish to the web.** Yes.\n\n### New\n- **Publish.** An address.\n- A pen.\n\n### Mended\n- The cloud copy.\n\n### For people who run their own server\n- A limit for guesses.\n",
    );
    const groups = [{ title: "New", items: [{ lead: "", text: "A pen." }] }];
    expect(newsFor(all)).toEqual([{ version: "1.0.0", date: "", groups }]);
    vi.stubEnv("VITE_RUNE_SERVER", "1");
    expect(newsFor(all)).toEqual(all);
  });

  it("offers the workspace of the Windows app, and no server", async () => {
    tauri.on = true;
    vi.stubGlobal("__RUNE_LOCAL_PORT__", 4123);
    await show(<AccountMenu />);
    expect(place.textContent).toContain("On this computer");
    expect(words()).not.toMatch(SERVER_WORDS);
  });

  it("shows nothing in its place where there is no such workspace", async () => {
    tauri.on = true;
    await show(<AccountMenu />);
    expect(place.textContent).toBe("");
  });
});

describe("somebody who uses a server", () => {
  it("finds signing in and the organisations again in the app that knows the address", async () => {
    tauri.on = true;
    localStorage.setItem("rune.server", "https://studio.example/api");
    await show(<AccountMenu />);
    expect(place.textContent).toContain("Sign in");
    expect(speaking()).toContain("Publish…");
  });

  it("is signed in again, and reaches the organisations by their address", async () => {
    localStorage.setItem("rune.business.org", "o1");
    window.location.hash = "#/b/o1/home";
    await show(<App />);
    await vi.waitFor(() => expect(words()).toContain("The server isn't answering"), 10_000);
    expect(restore).toHaveBeenCalled();
  });

  // Last: what is found stays found until the app is closed.
  it("whose projects have a copy there sees them, and the way to it", async () => {
    const doc = createDocument({ name: "Harbour" });
    const cloud = { remoteId: "r1", baseRevision: 3, lastSyncedAt: "2026-01-01T00:00:00.000Z" };
    await getPlatform().projects.put(doc, {
      cloud: { ...cloud, dirtySinceSync: false, changeSeq: 0 },
    });
    expect(speaking()).toEqual([]);
    act(() => start(place.appendChild(document.createElement("div"))));
    await vi.waitFor(() => expect(words()).toContain("Synced"), 10_000);
    expect(words()).toContain("Harbour");
    expect(words()).toContain("Sign in");
    expect(restore).toHaveBeenCalled();
    await press("More");
    expect(words()).toContain("Organisations");
    expect(speaking()).toContain("Share with your team…");
  });
});

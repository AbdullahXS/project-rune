import "fake-indexeddb/auto";
import { createDocument, type RuneDocument, sequentialIds } from "@rune/document";
import { Box } from "lucide-react";
import { act, lazy, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseHash } from "../app/router.ts";
import { start } from "../app/start.tsx";
import { SessionContext } from "../composition/context.tsx";
import { createSession } from "../composition/session.ts";
import { Timeline } from "../composition/Timeline.tsx";
import { sample } from "../composition/testing.ts";
import { commandList } from "../editor/canvas/CommandMenu.tsx";
import { Editor } from "../editor/Editor.tsx";
import InsertPanel from "../editor/InsertPanel.tsx";
import { type MenuHost, menuSections } from "../editor/menubar/menus.ts";
import { EditorStoreContext } from "../editor/store-context.tsx";
import { Settings } from "../engine/Settings.tsx";
import { NewProjectDialog } from "../features/projects/NewProjectDialog.tsx";
import { ProjectsHome } from "../features/projects/ProjectsHome.tsx";
import { getPlatform } from "../platform/index.ts";
import { createEditorStore, type EditorStore } from "../store/editor-store.ts";
import { ENTRIES, entriesOf } from "./index.ts";
import { addEntry } from "./testing.ts";
import type { TimelineMark, TrackEntry } from "./types.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { CSS?: unknown }).CSS ??= { escape: (v: string) => v, supports: () => false };

// The pages themselves are drawn in frames, which jsdom does not have.
vi.mock("../editor/canvas/Canvas.tsx", () => ({ Canvas: () => null }));
vi.mock("../features/projects/FrameThumb.tsx", () => ({ FrameThumb: () => null }));
vi.mock("../app/App.tsx", () => ({ App: () => null }));

let root: Root;
let host: HTMLElement;
const undo: (() => void)[] = [];
const add = (track: keyof typeof ENTRIES, entry: TrackEntry) => undo.push(addEntry(track, entry));

beforeEach(() => {
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", Observer);
  vi.stubGlobal("IntersectionObserver", Observer);
  window.location.hash = "#/";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  for (const back of undo.splice(0)) back();
  vi.unstubAllGlobals();
});

const settle = () => act(() => new Promise((r) => setTimeout(r, 30)));
async function show(ui: ReactNode) {
  act(() => root.render(ui));
  await settle();
}
const text = () => document.body.textContent ?? "";
const button = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("button, [role=menuitem]")].find(
    (b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name,
  );
async function press(name: string) {
  const el = button(name);
  if (!el) throw new Error(`No ${name}`);
  act(() => el.click());
  await settle();
}
/** As a track writes it: loaded when it is first shown. */
const screen = (words: string) =>
  lazy(async () => ({ default: () => <p>{words}</p> }) as { default: () => React.JSX.Element });

const project = (name = "T") => createDocument({ name, ids: sequentialIds() });
const storeOf = (doc: RuneDocument): EditorStore =>
  createEditorStore({ doc, save: async () => {}, now: () => 1 });
const THEIRS = { ...project("Theirs"), languages: { list: [{ lang: "de" }] } };
const PickTheirs = ({ onChosen }: { onChosen: (doc: RuneDocument) => void }) => (
  <button type="button" onClick={() => onChosen(THEIRS)}>
    Pick it
  </button>
);
const Looking = ({ query }: { query: string }) => <p>Looking for [{query}]</p>;
const Code = () => <p>QR code</p>;
const within = (store: EditorStore, ui: ReactNode) => (
  <EditorStoreContext.Provider value={store}>{ui}</EditorStoreContext.Provider>
);
const menuHost = {
  panels: [],
  dark: true,
  signedIn: false,
} as unknown as MenuHost;

it("is one file per track, all read", () => {
  expect(Object.keys(ENTRIES).sort()).toEqual(
    ["assets", "business", "devices", "film", "import", "material", "output", "studio"].sort(),
  );
  for (const track of Object.keys(ENTRIES) as (keyof typeof ENTRIES)[])
    add(track, { settings: [{ id: track, title: track, Component: () => null }] });
  expect(entriesOf("settings").length).toBe(8);
});

describe("commands", () => {
  it("are in their menu and in the command menu, and run", () => {
    const store = storeOf(project());
    const run = vi.fn();
    const labels = (id: "file" | "view") =>
      menuSections(id, store, menuHost)
        .flat()
        .map((e) => e.label);
    const before = { file: labels("file"), all: commandList(store).length };
    const own = ENTRIES.output.commands ?? [];
    add("output", {
      commands: [...own, { id: "x", label: "Hand over", icon: Box, menu: "file", run }],
    });
    const file = labels("file");
    // Others may have added theirs after it.
    expect(file.filter((label) => !before.file.includes(label))).toEqual(["Hand over"]);
    expect(file.at(-1)).toBe("Close project");
    expect(labels("view")).not.toContain("Hand over");
    const command = commandList(store).find((c) => c.label === "Hand over");
    expect(commandList(store)).toHaveLength(before.all + 1);
    command?.run();
    expect(run).toHaveBeenCalledWith(store);
  });

  it("are grey where they cannot be used, and gone where they make no sense", () => {
    const store = storeOf(project());
    let on = false;
    const base = { icon: Box, menu: "view" as const, run() {} };
    add("film", {
      commands: [
        { ...base, id: "film", label: "Speed ramp", in: "film" },
        { ...base, id: "both", label: "Both", in: "both", checked: () => on },
        { ...base, id: "off", label: "Off", enabled: () => false },
        { ...base, id: "none", label: "None", shown: () => false },
      ],
    });
    // The app has commands of its own in this menu.
    const added = () =>
      menuSections("view", store, menuHost)
        .at(-1)
        ?.filter((c) => ["film", "both", "off", "none"].includes(c.id));
    const row = (id: string, disabled: boolean) => expect.objectContaining({ id, disabled });
    expect(added()).toEqual([row("film", true), row("both", false), row("off", true)]);
    expect(commandList(store).map((c) => c.label)).not.toContain("Speed ramp");
    on = true;
    store.setState({ compositionId: "k" });
    expect(added()?.[0]).toEqual(row("film", false));
    expect(added()?.[1]).toMatchObject({ checked: true, disabled: false });
  });
});

it("a settings section is under its own heading", async () => {
  await show(<Settings onClose={() => {}} />);
  const headings = () => [...document.querySelectorAll("h3")].map((h) => h.textContent);
  const before = headings();
  act(() => root.render(null));
  add("devices", { settings: [{ id: "s", title: "Backup", Component: screen("Every day") }] });
  await show(<Settings onClose={() => {}} />);
  expect(headings()).toEqual([...before, "Backup"]);
  expect(text()).toContain("Every day");
});

describe("start page", () => {
  const run = vi.fn();
  const entry: TrackEntry = {
    start: [
      { id: "mine", label: "Try it out", icon: Box, run },
      { id: "all", label: "Back up", icon: Box, small: true, Dialog: screen("Which projects?") },
    ],
  };
  it("shows entries beside the projects, small ones under More", async () => {
    await getPlatform().projects.put(project("One"));
    await show(<ProjectsHome />);
    expect(button("Try it out")).toBeUndefined();
    act(() => root.render(null));
    add("assets", entry);
    await show(<ProjectsHome />);
    expect(button("Try it out")?.closest("nav")).not.toBeNull();
    await press("Try it out");
    expect(run).toHaveBeenCalledOnce();
    expect(button("Back up")).toBeUndefined();
    await press("More");
    await press("Back up");
    expect(text()).toContain("Which projects?");
  });
  it("opens projects that are dropped on it, and says what cannot be opened", async () => {
    await show(<ProjectsHome />);
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.assign(drop, {
      dataTransfer: { files: [new File(["x"], "notes.txt")], types: ["Files"] },
    });
    act(() => void document.querySelector("main")?.dispatchEvent(drop));
    // What opens files is loaded when the first one comes.
    await vi.waitFor(async () => {
      await settle();
      expect(text()).toContain(
        'Could not import "notes.txt". Rune opens .rune, PSD, PDF, SVG and picture files.',
      );
    }, 10_000);
  });
});

it("another way to begin hands its design to New project", async () => {
  add("material", {
    newProject: [
      {
        id: "theirs",
        label: "Theirs",
        icon: Box,
        Component: PickTheirs,
      },
      {
        id: "logos",
        label: "Logos only",
        icon: Box,
        suits: (w) => w === "logo",
        Component: () => null,
      },
    ],
  });
  await show(<NewProjectDialog open onClose={() => {}} />);
  expect(button("Logos only")).toBeUndefined();
  await press("Theirs");
  expect(button("Create")?.hasAttribute("disabled")).toBe(true);
  await press("Pick it");
  await press("Create");
  await vi.waitFor(() => expect(window.location.hash).toContain("#/p/"), { timeout: 10_000 });
  const id = window.location.hash.slice("#/p/".length);
  expect(id).not.toBe(THEIRS.id);
  expect(await getPlatform().projects.get(id)).toMatchObject({ id, languages: THEIRS.languages });
});

it("a library is a tab of Insert and gets what is searched for", async () => {
  add("assets", {
    insert: [
      { id: "mine", label: "Mine", Component: Looking },
      { id: "film", label: "Clips", suits: (w) => w === "video", Component: () => null },
    ],
  });
  await show(within(storeOf(project()), <InsertPanel start={null} onDone={() => {}} />));
  expect(button("Clips")).toBeUndefined();
  await press("Mine");
  expect(text()).toContain("Looking for []");
  await press("UI kit");
  expect(text()).not.toContain("Looking for");
});

it("a panel opens in the editor, and a section stands in the inspector", async () => {
  add("studio", {
    panels: [
      { id: "replace", title: "Find and replace", icon: Box, Component: screen("Find what?") },
      { id: "secret", title: "Save as template", quiet: true, Component: screen("Which name?") },
    ],
    inspector: [{ id: "code", applies: (n) => n.type === "section", Component: Code }],
  });
  const store = storeOf(project());
  await show(within(store, <Editor />));
  await press("More panels");
  expect(button("Find and replace")).toBeDefined();
  expect(button("Save as template")).toBeUndefined();
  await press("Find and replace");
  expect(document.querySelector('aside[aria-label="Find and replace"]')?.textContent).toContain(
    "Find what?",
  );
  act(() => store.getState().openPanel("secret"));
  await settle();
  expect(text()).toContain("Which name?");
  expect(text()).not.toContain("QR code");
  const { doc, dispatch, select } = store.getState();
  const parentId = doc.pages[doc.pageOrder[0] as string]?.rootId;
  const params = { parentId, node: { id: "n_section01", type: "section" } };
  act(() => {
    dispatch([{ type: "node.insert", params }], { label: "i" });
    select("n_section01");
  });
  await settle();
  expect(text()).toContain("QR code");
});

it("a screen has its own address", () => {
  expect(parseHash("#/example/all")).toEqual({ name: "home" });
  add("assets", { screens: [{ prefix: "#/example", Component: () => null }] });
  expect(parseHash("#/example/all")).toEqual({ name: "extra", prefix: "#/example", path: "/all" });
});

it("marks stand on the ruler of a film and lead there", async () => {
  const { doc, compId } = sample();
  const store = storeOf(doc);
  store.getState().openComposition(compId);
  const session = createSession(store, compId);
  const ui = within(
    store,
    <SessionContext.Provider value={session}>
      <Timeline />
    </SessionContext.Provider>,
  );
  await show(ui);
  expect(document.querySelector(".tl-mark")).toBeNull();
  act(() => root.render(null));
  const open = vi.fn();
  const stopped = vi.fn();
  let tell: (marks: TimelineMark[]) => void = () => {};
  add("business", {
    marks: [
      {
        id: "comments",
        watch({ compositionId }, show) {
          tell = show;
          show([{ id: "1", start: 0, label: `On ${compositionId}`, open }]);
          return stopped;
        },
      },
    ],
  });
  await show(ui);
  await press(`On ${compId}`);
  expect(open).toHaveBeenCalledOnce();
  act(() => tell([]));
  expect(document.querySelector(".tl-mark")).toBeNull();
  act(() => root.render(null));
  expect(stopped).toHaveBeenCalledOnce();
});

it("what begins with the app runs once, and one that fails stops no other", async () => {
  const run = vi.fn();
  add("devices", { begin: [() => Promise.reject(new Error("no"))] });
  add("film", { begin: [run] });
  const place = document.createElement("div");
  act(() => start(place));
  await settle();
  expect(run).toHaveBeenCalledOnce();
});

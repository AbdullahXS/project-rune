/** What someone puts into the slot of a component is never lost: over every way it is kept. */
import { Blob as NodeBlob } from "node:buffer";
import {
  commit,
  createDocument,
  loadDocument,
  type Operation,
  type RuneDocument,
  sequentialIds,
} from "@rune/document";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { packRune, readRunePackage } from "../features/rune-file.ts";
import { createWebPlatform } from "../platform/web.ts";
import type { EditorStore } from "../store/editor-store.ts";
import { readLeftover } from "../store/leftover.ts";
import { EditorRoute } from "./EditorRoute.tsx";
import { duplicatePage } from "./pages/page-commands.ts";

const app = vi.hoisted(() => ({}) as { platform: unknown; store: unknown });
vi.mock("../platform/index.ts", () => ({ getPlatform: () => app.platform }));
vi.mock("../sync/instance.ts", () => ({
  getSyncEngine: () => ({
    notifyLocalChange: async () => {},
    learnRole: async () => {},
    attach: () => () => {},
    getStatus: () => ({ phase: "off" }),
    subscribe: () => () => {},
  }),
}));
vi.mock("./Editor.tsx", async () => {
  const { useEditorStore } = await import("./store-context.tsx");
  return {
    Editor: () => {
      app.store = useEditorStore();
      return null;
    },
  };
});

// jsdom's Blob cannot be read in pieces, which packing a version does.
globalThis.Blob = NodeBlob as unknown as typeof Blob;

const op = (type: string, params: Record<string, unknown>) => ({ type, params }) as Operation;

/** A card with a slot, used twice; the second one holds three elements of its own. */
function cards(): RuneDocument {
  const base = createDocument({ name: "Cards", kind: "website", ids: sequentialIds("cards") });
  const root = base.pages[base.pageOrder[0] as string]?.rootId as string;
  const text = (id: string, words: string) => ({ type: "text", id, props: { text: words } });
  const inside = (node: Record<string, unknown>, index: number) =>
    op("node.insert", {
      parentId: "n_second001",
      index,
      node: { ...node, fills: "n_cardbody1" },
    });
  const children = [
    {
      type: "frame",
      id: "n_card00001",
      name: "Card",
      children: [
        { type: "frame", id: "n_cardbody1", children: [text("n_cardtext1", "Usual words")] },
      ],
    },
    text("n_tag000001", "New"),
  ];
  const made = commit(
    base,
    [
      op("node.insert", { parentId: root, node: { type: "section", id: "n_section01", children } }),
      op("component.create", { nodeId: "n_card00001", componentId: "c_card00001", name: "Card" }),
      op("component.create", { nodeId: "n_tag000001", componentId: "c_tag000001", name: "Tag" }),
      op("componentSet.create", { setId: "t_cards0001", componentIds: ["c_card00001"] }),
      op("componentSet.addProperty", {
        setId: "t_cards0001",
        propertyId: "q_content01",
        name: "Content",
        kind: "slot",
        parts: ["n_cardbody1"],
      }),
      op("node.insert", {
        parentId: "n_section01",
        node: { type: "instance", id: "n_second001", props: { componentId: "c_card00001" } },
      }),
      inside(text("n_loose0001", "Loose words"), 0),
      inside({ type: "button", id: "n_button001", props: { label: "Button" } }, 1),
      inside({ type: "instance", id: "n_tagcopy01", props: { componentId: "c_tag000001" } }, 2),
    ],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(made.error.message);
  return made.doc;
}

const wordsIn = (doc: RuneDocument, instance = "n_second001") =>
  doc.nodes[instance]?.children.map((id) => {
    const node = doc.nodes[id];
    const slot = node?.fills === "n_cardbody1";
    return node?.type === "text" && slot ? node.props.text : slot && node?.type;
  });
const read = (raw: unknown): RuneDocument => {
  const loaded = loadDocument(raw);
  if (!loaded.ok) throw new Error(loaded.message);
  return loaded.doc;
};

const platform = createWebPlatform(`slots-${Math.random()}`);
const { put } = platform.projects;
let root: Root;

const store = () => app.store as EditorStore;
const doc = () => store().getState().doc;
const saved = () => vi.waitFor(() => expect(store().getState().saveState).toBe("saved"), 3000);
const write = (text: string) => {
  const done = store()
    .getState()
    .dispatch([op("node.updateProps", { nodeId: "n_loose0001", props: { text } })], {
      label: "Edit text",
    });
  expect(done.ok ? "" : done.error.message).toBe("");
};
async function open(id: string) {
  app.store = undefined;
  root = createRoot(document.body.appendChild(document.createElement("div")));
  root.render(<EditorRoute id={id} />);
  await vi.waitFor(() => expect(app.store).toBeDefined(), 5000);
}
/** The page is gone at once: nothing it still wanted to write is written. */
function vanish() {
  window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  platform.projects.put = () => new Promise(() => {});
  root.unmount();
}

const mine = ["My own words", "button", "instance"];

beforeEach(async () => {
  localStorage.clear();
  app.platform = platform;
  platform.projects.put = put;
  const start = cards();
  await platform.projects.put(start);
  await open(start.id);
  expect(wordsIn(doc())).toEqual(["Loose words", "button", "instance"]);
});
afterEach(() => root.unmount());

it("is there again after it was saved", async () => {
  write("My own words");
  await saved();
  const before = doc();
  vanish();
  expect(readLeftover(before.id)).toBeNull();
  platform.projects.put = put;
  await open(before.id);
  expect(wordsIn(doc())).toEqual(mine);
  expect(doc()).toEqual(before);
});

it("is there again when the page closed before it was saved", async () => {
  write("My own words");
  const before = doc();
  expect(store().getState().saveState).toBe("saving");
  vanish();
  expect(wordsIn(read(await platform.projects.get(before.id)))?.[0]).toBe("Loose words");
  platform.projects.put = put;
  await open(before.id);
  expect(doc()).toEqual(before);
  expect(wordsIn(read(await platform.projects.get(before.id)))).toEqual(mine);
});

it("comes along in a .rune file and in a version", async () => {
  write("My own words");
  await saved();
  const packed = await readRunePackage(await packRune(doc()));
  if (!packed.ok) throw new Error(packed.message);
  expect(packed.doc).toEqual(doc());

  const { id } = await platform.versions.add(doc(), { reason: "auto" });
  const then = doc();
  store()
    .getState()
    .dispatch(
      ["n_loose0001", "n_button001", "n_tagcopy01"].map((nodeId) => op("node.delete", { nodeId })),
      { label: "Reset" },
    );
  expect(wordsIn(doc())).toEqual([]);
  const version = read(await platform.versions.get(then.id, id));
  store()
    .getState()
    .dispatch([op("version.restore", { document: version })], { label: "Restore version" });
  expect(wordsIn(doc())).toEqual(mine);
  await saved();
  expect(wordsIn(read(await platform.projects.get(then.id)))).toEqual(mine);
});

it("is undone and done again, and stored as it is then", async () => {
  write("My own words");
  store().getState().undo();
  expect(wordsIn(doc())?.[0]).toBe("Loose words");
  store().getState().redo();
  expect(wordsIn(doc())).toEqual(mine);
  await saved();
  expect(read(await platform.projects.get(doc().id))).toEqual(doc());
  store().getState().undo();
  await saved();
  expect(wordsIn(read(await platform.projects.get(doc().id)))?.[0]).toBe("Loose words");
});

it("is copied with the page, and the copy is on its own", async () => {
  write("My own words");
  duplicatePage(store(), doc().pageOrder[0] as string);
  const copy = Object.values(doc().nodes).find(
    (n) => n.type === "instance" && n.id !== "n_second001" && n.children.length === 3,
  );
  expect(copy && wordsIn(doc(), copy.id)).toEqual(mine);
  write("Changed later");
  await saved();
  const kept = read(await platform.projects.get(doc().id));
  expect(copy && wordsIn(kept, copy.id)).toEqual(mine);
  expect(wordsIn(kept)?.[0]).toBe("Changed later");
});

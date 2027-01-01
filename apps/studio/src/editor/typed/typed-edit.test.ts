// @vitest-environment node
import { createDocument, createId, validateDocument } from "@rune/document";
import { expect, it } from "vitest";
import { createEditorStore } from "../../store/editor-store.ts";
import { type TypedEdit, typedEdit } from "./typed-edit.ts";

function design() {
  const doc = createDocument({ name: "T", kind: "website" });
  const parentId = doc.pages[doc.pageOrder[0]!]!.rootId;
  const store = createEditorStore({ doc, save: async () => {} });
  const ids = { big: createId("n"), small: createId("n"), text: createId("n") };
  const [button, locked] = [createId("n"), createId("n")];
  const children = [
    {
      id: ids.big,
      type: "heading",
      props: { text: "A", level: 1 },
      style: { base: { fontSize: 64 } },
    },
    {
      id: ids.small,
      type: "heading",
      props: { text: "B", level: 2 },
      style: { base: { fontSize: 40 } },
    },
    { id: ids.text, type: "text", props: { text: "C" }, style: { base: { fontSize: 16 } } },
    { id: button, type: "button", props: { label: "D" }, style: { base: { borderRadius: 4 } } },
    {
      id: locked,
      type: "heading",
      props: { text: "E", level: 2 },
      style: { base: { fontSize: 30 } },
    },
  ];
  const done = store.getState().dispatch(
    [
      {
        type: "node.insert",
        params: { parentId, node: { id: createId("n"), type: "section", children } },
      },
      { type: "node.setLocked", params: { nodeId: locked, locked: true } },
    ],
    { label: "Set up" },
  );
  if (!done.ok) throw new Error(done.error.message);
  store.getState().select(null);
  const read = (typed: string) => typedEdit(store.getState(), typed);
  const edit = (typed: string): TypedEdit => {
    const made = read(typed);
    if (!made || "problem" in made) throw new Error(made?.problem ?? `not understood: ${typed}`);
    return made;
  };
  const style = (id: string) => store.getState().doc.nodes[id]!.style;
  return { ...ids, button, locked, store, read, edit, style };
}

it("says what would change, and changes nothing by itself", () => {
  const { store, edit, big, small, text, locked, style } = design();
  const before = store.getState().doc;
  const made = edit("make all headings 48");
  expect(made.title).toBe("Size 48 for 2 headings on this page");
  expect(made.detail).toBe("Now 40 and 64. 1 is locked and stays.");
  expect(store.getState().doc).toBe(before);
  expect(store.getState().dispatch(made.ops, { label: made.title }).ok).toBe(true);
  expect([big, small, text, locked].map((id) => style(id).base.fontSize)).toEqual([48, 48, 16, 30]);
  expect(validateDocument(store.getState().doc).ok).toBe(true);
  store.getState().undo();
  expect(style(big).base.fontSize).toBe(64);
});

it.each([
  ["headings size 48px", { fontSize: 48 }],
  ["set the h1 size to 48", { fontSize: 48 }],
  ["Headings bold", { fontWeight: 700 }],
  ["headings weight 300", { fontWeight: 300 }],
  ["headings colour #333", { color: "#333333" }],
  ["headings color white", { color: "#ffffff" }],
  ["headings color accent", { color: { token: "color.accent" } }],
  ["center headings", { textAlign: "center" }],
  ["heading opacity 50%", { opacity: 0.5 }],
  ["buttons radius 8", { borderRadius: 8 }],
  ["buttons background #ff0000", { backgroundColor: "#ff0000" }],
])("reads “%s”", (typed, set) => {
  const { edit } = design();
  expect(edit(typed).ops[0]).toMatchObject({ type: "node.updateStyle", params: { set } });
});

it("means the selection when no kind is named", () => {
  const { store, read, edit, text } = design();
  expect(read("size 20")).toEqual({
    problem: "Select something first, or name it, as in “headings size 20”.",
  });
  store.getState().select(text);
  const made = edit("size 20");
  expect(made.title).toBe("Size 20 for the selection");
  expect(made.ops).toHaveLength(1);
});

it("reaches other pages only when asked to", () => {
  const { store, edit, read } = design();
  const added = store
    .getState()
    .dispatch([{ type: "page.add", params: { name: "Two", slug: "two" } }] as never, {
      label: "Page",
    });
  if (!added.ok) throw new Error(added.error.message);
  const { doc, setActivePage } = store.getState();
  setActivePage(doc.pageOrder.at(-1)!);
  expect(read("headings 48")).toEqual({ problem: "There are no headings on this page." });
  expect(edit("headings 48 everywhere").title).toBe("Size 48 for 2 headings in the whole design");
});

it("changes the screen size being edited", () => {
  const { store, edit } = design();
  store.getState().setViewport("mobile");
  const made = edit("headings 28");
  expect(made.title).toContain("on phones");
  expect(made.ops[0]).toMatchObject({ params: { target: "mobile", set: { fontSize: 28 } } });
});

it("does what can be seen, and says what it leaves", () => {
  const { store, edit, big, button, style } = design();
  const set = (nodeId: string, set: object) => {
    const op = { type: "node.updateStyle", params: { nodeId, target: "base", set } };
    const done = store.getState().dispatch([op] as never, { label: "Set up" });
    if (!done.ok) throw new Error(done.error.message);
  };
  // A gradient hides the colour below it.
  const stops = [
    { color: "#000000", at: 0 },
    { color: "#ffffff", at: 100 },
  ];
  set(big, { textGradient: { type: "linear", angle: 0, stops } });
  const made = edit("headings colour #333");
  expect(made.ops).toHaveLength(1);
  expect(made.detail).toContain("1 has a gradient or picture and stays.");
  // Corners set one by one would win over the one for all.
  set(button, { borderTopLeftRadius: 20 });
  store.getState().dispatch(edit("buttons radius 4").ops, { label: "Radius" });
  expect(style(button).base).toMatchObject({ borderRadius: 4 });
  expect(style(button).base.borderTopLeftRadius).toBeUndefined();
});

it("does not guess", () => {
  const { read } = design();
  for (const typed of [
    "",
    "zoom in",
    "headings",
    "headings nice",
    "headings 48 blue sky",
    "48",
    "undo",
  ]) {
    expect(read(typed)).toBeNull();
  }
  expect(read("headings size 9000")).toEqual({ problem: "Size goes from 6 to 400." });
  expect(read("headings gap 8")).toEqual({ problem: "Headings have no gap to change." });
  expect(read("buttons radius 4")).toEqual({ problem: "It is like that already." });
});

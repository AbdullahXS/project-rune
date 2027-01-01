// @vitest-environment node
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createDocument, createId, validateDocument } from "@rune/document";
import { FontBook } from "@rune/print";
import { beforeEach, expect, it, vi } from "vitest";
import { createEditorStore } from "../../store/editor-store.ts";
import { bendText, changeBent } from "./bend-command.ts";
import { bentOf } from "./bent.ts";

// What a real browser lays out. e2e/bend-text.spec.ts looks at the result there.
const seen = vi.hoisted(() => ({ look: {} as object, book: null as unknown, asked: "" }));
vi.mock("../export/print-export.ts", () => ({}));
vi.mock("../export/layout.ts", () => ({
  loadResources: async () => ({}),
  layoutPage: async () => ({
    document: {
      querySelector: () => ({}),
      defaultView: { getComputedStyle: () => seen.look },
    },
    dispose() {},
  }),
}));
vi.mock("../export/fontbook.ts", () => ({
  fontBookOf: async (doc: object) => {
    seen.asked = JSON.stringify(doc);
    return seen.book;
  },
}));

const file = createRequire(import.meta.url).resolve(
  "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2",
);
beforeEach(() => {
  vi.stubGlobal("CSS", { escape: (id: string) => id });
  const book = new FontBook();
  seen.look = {
    fontFamily: '"Geist", sans-serif',
    fontSize: "40px",
    fontWeight: "600",
    fontStyle: "normal",
    letterSpacing: "normal",
    textTransform: "uppercase",
    color: "rgb(17, 34, 51)",
  };
  seen.book = book;
  book.add({ family: "Geist", bytes: new Uint8Array(readFileSync(file)), weight: [100, 900] });
});

function withHeading(props: object = {}, style: object = {}) {
  const doc = createDocument({ name: "T", kind: "ui" });
  for (const font of Object.values(doc.dna.font)) font.family = "Geist";
  const parentId = doc.pages[doc.pageOrder[0]!]!.rootId;
  const store = createEditorStore({ doc, save: async () => {} });
  const [section, id] = [createId("n"), createId("n")];
  const heading = {
    ...{ id, type: "heading", name: "Title", style: { base: style } },
    props: { text: "Fresh bread", level: 1, ...props },
  };
  const node = { id: section, type: "section", children: [heading] };
  const done = store
    .getState()
    .dispatch([{ type: "node.insert", params: { parentId, node } }], { label: "Set up" });
  expect(done.ok).toBe(true);
  return { store, section, id };
}
/** The one drawing of the design, what it was made of, and the element that shows it. */
const drawing = (store: ReturnType<typeof withHeading>["store"]) => {
  const { doc, selection } = store.getState();
  const [asset] = Object.values(doc.assets);
  if (asset?.kind !== "vector") throw new Error("no drawing");
  return { asset, made: bentOf(asset), node: doc.nodes[selection!]! };
};

it("puts a text on an arc in one step, with the look it had", async () => {
  const { store, section, id } = withHeading();
  expect(await bendText(store, id)).toBeNull();
  const { asset, made, node } = drawing(store);
  expect(validateDocument(store.getState().doc).ok).toBe(true);
  expect(made).toMatchObject({ words: "FRESH BREAD", size: 40, weight: 600, colour: "#112233" });
  expect(made!.bend).toBeGreaterThan(0);
  expect(node).toMatchObject({
    type: "vector",
    name: "Title",
    a11y: { label: "FRESH BREAD" },
    style: { base: { width: asset.viewBox[2], maxWidth: "100%" } },
  });
  store.getState().undo();
  expect(store.getState().doc.nodes[section]?.children).toEqual([id]);
});

it("changes the words, asks for their letters, and keeps the letters as large", async () => {
  const { store, id } = withHeading();
  await bendText(store, id);
  const before = drawing(store);
  expect(await changeBent(store, before.asset.id, { words: "Fresh bread every day" })).toBeNull();
  const after = drawing(store);
  expect(after.asset.id).toBe(before.asset.id);
  expect(after.made).toEqual({ ...before.made, words: "Fresh bread every day" });
  expect(seen.asked).toContain("Fresh bread every day");
  expect(after.node.a11y?.label).toBe("Fresh bread every day");
  expect(after.node.style.base.width).toBeCloseTo(after.asset.viewBox[2], 1);
  expect(after.asset.viewBox[2]).toBeGreaterThan(before.asset.viewBox[2]);
});

it("stays around its middle where it was placed freely", async () => {
  const { store, id } = withHeading({}, { position: "absolute", left: 100, top: 50 });
  await bendText(store, id);
  const middle = () => {
    const { width, left } = drawing(store).node.style.base as { width: number; left: number };
    return left + width / 2;
  };
  const before = middle();
  await changeBent(store, drawing(store).asset.id, { bend: 100 });
  expect(middle()).toBeCloseTo(before, 1);
});

it("does all of several quick changes, and keeps a colour given since", async () => {
  const { store, id } = withHeading();
  await bendText(store, id);
  const { asset } = drawing(store);
  const nodes = Object.fromEntries(
    Object.entries(asset.nodes).map(([key, n]) => [key, { ...n, fill: "#aa0000" }]),
  );
  const painted = { type: "asset.replace", params: { asset: { ...asset, nodes } } };
  store.getState().dispatch([painted] as never, { label: "Colour" });
  await Promise.all([
    changeBent(store, asset.id, { bend: 80 }),
    changeBent(store, asset.id, { size: 60 }),
    changeBent(store, asset.id, { bend: 90 }),
  ]);
  expect(drawing(store).made).toMatchObject({ bend: 90, size: 60, colour: "#aa0000" });
});

it("says why it cannot, and changes nothing", async () => {
  const data = withHeading({ text: "Page {{page}}" });
  expect(await bendText(data.store, data.id)).toContain("filled in by data");
  const long = withHeading({ text: "a".repeat(201) });
  expect(await bendText(long.store, long.id)).toContain("200");
  const mixed = withHeading({ runs: [{ start: 6, end: 11, weight: 800 }] });
  expect(await bendText(mixed.store, mixed.id)).toContain("one look");
  seen.look = { ...seen.look, color: "rgba(0, 0, 0, 0.5)" };
  const pale = withHeading();
  expect(await bendText(pale.store, pale.id)).toContain("solid colour");
  for (const { store, id } of [data, long, mixed, pale]) {
    expect(store.getState().doc.nodes[id]?.type).toBe("heading");
  }
  const { store, id } = withHeading();
  seen.look = { ...seen.look, color: "rgb(0, 0, 0)" };
  await bendText(store, id);
  const { asset } = drawing(store);
  expect(await changeBent(store, asset.id, { words: "漢" })).toContain("font");
  expect(drawing(store).asset).toEqual(asset);
});

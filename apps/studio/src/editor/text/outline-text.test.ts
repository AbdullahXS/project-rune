// @vitest-environment node
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import {
  createDocument,
  createId,
  type RuneNode,
  type StyleSet,
  VectorAssetSchema,
  validateDocument,
} from "@rune/document";
import { FontBook, type Item } from "@rune/print";
import { beforeEach, expect, it, vi } from "vitest";
import { createEditorStore } from "../../store/editor-store.ts";
import { outlineAsset, outlineText, shapeStyle } from "./outline-text.ts";

// What a real browser lays out and draws. e2e/outline-text.spec.ts looks at the result there.
const drawn = vi.hoisted(() => ({ items: [] as unknown[], book: null as unknown, id: "" }));
vi.mock("../export/print-export.ts", () => ({
  printPages: async () => ({ pages: [{ items: drawn.items }], book: drawn.book }),
}));
vi.mock("../export/layout.ts", () => ({
  loadResources: async () => ({}),
  layoutPage: async () => ({ document: null, dispose() {} }),
  measureBoxes: () => ({ [drawn.id]: { x: 100, y: 50, width: 200, height: 60 } }),
}));

const file = createRequire(import.meta.url).resolve(
  "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2",
);
const red = { r: 1, g: 0, b: 0, a: 1 };
const box = { x: 100, y: 50, width: 200, height: 60 };
let book: FontBook;
beforeEach(() => {
  book = new FontBook();
  book.add({ family: "Geist", bytes: new Uint8Array(readFileSync(file)), weight: [100, 900] });
});
const words = (text: string, colour = red, more = {}): Item[] =>
  book
    .shape(text, 100, 100, { families: ["Geist"], italic: false, size: 40, weight: 400 })!
    .runs.map((run) => ({ type: "text", size: 40, colour, ...run, ...more }));

it("makes one shape of each letter, where it was, and none of a space", () => {
  const made = outlineAsset(words("Hi You"), book, box, "Hi You");
  if (!("asset" in made)) throw new Error(made.reason);
  const { asset } = made;
  expect(VectorAssetSchema.parse(asset)).toEqual(asset);
  expect(asset).toMatchObject({ name: "Hi You", viewBox: [0, 0, 200, 60] });
  expect(asset.rootIds).toHaveLength(5);
  const shapes = asset.rootIds.map((id) => asset.nodes[id]!);
  expect(shapes.every((n) => n.type === "path" && n.fill === "#ff0000")).toBe(true);
  // The H starts just right of the box and stands on the line 50 below its top.
  const [h] = shapes;
  const numbers = (h?.type === "path" ? h.d : "").match(/-?[\d.]+/g)!.map(Number);
  const xs = numbers.filter((_, i) => i % 2 === 0);
  const ys = numbers.filter((_, i) => i % 2 === 1);
  expect(Math.min(...xs)).toBeGreaterThan(0);
  expect(Math.max(...xs)).toBeLessThan(35);
  expect(Math.max(...ys)).toBeCloseTo(50, 0);
  expect(Math.min(...ys)).toBeGreaterThan(15);
});

it("keeps the link to a brand colour only where all letters have one colour", () => {
  const brand = { token: "color.primary" } as never;
  const fills = (items: Item[]) => {
    const made = outlineAsset(items, book, box, "x", brand);
    return "asset" in made ? Object.values(made.asset.nodes).map((n) => n.fill) : [];
  };
  expect(fills(words("ab"))).toEqual([brand, brand]);
  expect(fills([...words("a"), ...words("b", { ...red, r: 0 })])).toEqual(["#ff0000", "#000000"]);
  // A family without a bold is drawn thicker with a line of the same colour.
  const bold = outlineAsset(
    words("a", red, { stroke: { colour: red, width: 2 } }),
    book,
    box,
    "x",
    brand,
  );
  expect("asset" in bold && Object.values(bold.asset.nodes)[0]?.stroke).toEqual(brand);
});

it("moves with the groups around it, and keeps lines and see-through letters", () => {
  const stroke = { colour: red, width: 3 };
  const items: Item[] = [
    {
      type: "group",
      matrix: [1, 0, 0, 1, 1000, 0],
      items: words("l", { ...red, a: 0.5 }, { stroke }),
    },
  ];
  const made = outlineAsset(items, book, box, "x");
  if (!("asset" in made)) throw new Error(made.reason);
  const [shape] = Object.values(made.asset.nodes);
  expect(shape).toMatchObject({ stroke: "#ff0000", strokeWidth: 3, strokeLinejoin: "miter" });
  expect(shape?.fill).toBe("#ff000080");
  expect(shape?.type === "path" && Number(/M(-?[\d.]+)/.exec(shape.d)?.[1])).toBeGreaterThan(1000);
});

it("says why it cannot, rather than change the look", () => {
  const gradient = {
    type: "linear" as const,
    from: [0, 0] as [number, number],
    to: [1, 0] as [number, number],
    stops: [],
  };
  const reason = (items: Item[]) => {
    const made = outlineAsset(items, book, box, "x");
    return "reason" in made ? made.reason : "";
  };
  expect(reason(words("a", red, { paint: gradient }))).toContain("gradient");
  const image = { type: "image", x: 0, y: 0, width: 1, height: 1 } as unknown as Item;
  expect(reason([image])).toContain("cannot be read as shapes");
  expect(reason([])).toContain("no letters");
});

it("leaves the place and the effects, and drops what only text has", () => {
  const style = {
    base: {
      position: "absolute",
      left: 4,
      fontSize: 40,
      color: "#ff0000",
      width: "auto",
      paddingTop: 8,
      opacity: 0.5,
    },
    mobile: { fontSize: 20, left: 2, width: 50 },
  } as unknown as StyleSet;
  expect(shapeStyle({ style } as RuneNode, box, true)).toEqual({
    base: { position: "absolute", left: 4, opacity: 0.5, width: 200, height: 60, flexShrink: 0 },
    mobile: { left: 2 },
  });
});

it("grows no wider than the page on a phone, and keeps its proportions", () => {
  const style = { base: { fontSize: 40 } } as unknown as StyleSet;
  expect(shapeStyle({ style } as RuneNode, box, false)).toEqual({
    base: { width: 200, maxWidth: "100%", flexShrink: 0 },
  });
});

function withHeading(props: object = {}) {
  const doc = createDocument({ name: "T", kind: "ui" });
  const parentId = doc.pages[doc.pageOrder[0]!]!.rootId;
  const store = createEditorStore({ doc, save: async () => {} });
  const [section, id, after] = [createId("n"), createId("n"), createId("n")];
  const done = store.getState().dispatch(
    [
      {
        type: "node.insert",
        params: {
          parentId,
          node: {
            id: section,
            type: "section",
            children: [
              { id, type: "heading", name: "Title", props: { text: "Hi You", level: 1, ...props } },
              { id: after, type: "text", props: { text: "Below" } },
            ],
          },
        },
      },
      { type: "node.setAnchor", params: { nodeId: id, anchor: "top" } },
    ],
    { label: "Set up" },
  );
  expect(done.ok).toBe(true);
  Object.assign(drawn, { items: words("Hi You"), book, id });
  return { store, section, id, after };
}

it("takes the place of the text in one step, which undo takes back", async () => {
  const { store, section, id, after } = withHeading();
  expect(await outlineText(store, id)).toBeNull();
  const { doc, selection } = store.getState();
  expect(validateDocument(doc).ok).toBe(true);
  expect(doc.nodes[section]?.children).toEqual([selection, after]);
  expect(doc.nodes[selection!]).toMatchObject({
    type: "vector",
    name: "Title",
    anchor: "top",
    a11y: { label: "Hi You" },
    style: { base: { width: 200, maxWidth: "100%" } },
  });
  store.getState().undo();
  expect(store.getState().doc.nodes[section]?.children).toEqual([id, after]);
  expect(Object.values(store.getState().doc.assets)).toEqual([]);
});

it("leaves words alone that data fills in", async () => {
  const { store, id } = withHeading({ text: "Page {{page}}" });
  expect(await outlineText(store, id)).toContain("filled in by data");
  expect(store.getState().doc.nodes[id]?.type).toBe("heading");
});

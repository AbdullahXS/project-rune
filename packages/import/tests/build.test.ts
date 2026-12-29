import {
  commit,
  createDocument,
  type ImageAsset,
  type Operation,
  validateDocument,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import { type BuildContext, elementOf, pageOps } from "../src/build.ts";
import type { ImportedPage, Part, TextPart } from "../src/parts.ts";

const photo: ImageAsset = {
  id: "a_picture01",
  kind: "image",
  name: "Photo",
  storage: {
    key: "x",
    mime: "image/png",
    bytes: 10,
    width: 10,
    height: 10,
    sha256: "0".repeat(64),
  },
  origin: "upload",
};
/** Every letter is half an em wide. */
const context: BuildContext = {
  pictures: new Map([["p1", photo]]),
  font: () => ({
    token: "font.body",
    ascent: 0.9,
    descent: 0.3,
    weights: [400, 700],
    width: (text, { size }) => text.length * size * 0.5,
  }),
};
const text = (more: Partial<TextPart> = {}): TextPart => ({
  kind: "text",
  box: { x: 20, y: 30, width: 50, height: 24 },
  text: "Hello",
  runs: [],
  family: "Arial",
  size: 20,
  weight: 600,
  italic: false,
  color: "#112233",
  align: "left",
  lineHeight: 1.2,
  spacing: 0,
  baseline: 48,
  ...more,
});
const page = (parts: Part[]): ImportedPage => ({
  name: "Leaflet",
  width: 400,
  height: 300,
  background: "#FFFFFF",
  parts,
});
const bases = (parts: Part[]) => {
  const { ops } = pageOps(page(parts), context, { slug: "leaflet" });
  const insert = ops.find((o) => o.type === "node.insert");
  const { node } = (insert as Operation).params as {
    node: { children: { style: { base: Record<string, unknown> } }[] };
  };
  return node.children.map((c) => c.style.base);
};

describe("parts to elements", () => {
  it("puts the first base line where it was", () => {
    const [style] = bases([text()]);
    // A line of 24 with letters of 24, 18 of them above the base line.
    expect(style).toMatchObject({ left: 20, top: 30, fontSize: 20, whiteSpace: "nowrap" });
    expect(style).not.toHaveProperty("width");
  });
  it("spaces the letters so that a line is as wide as it was, up to a limit", () => {
    expect(bases([text({ widths: [55] })])[0]?.letterSpacing).toBeCloseTo(0.05);
    expect(bases([text({ widths: [95] })])[0]?.letterSpacing).toBeCloseTo(0.07);
  });
  it("gives a paragraph room for its longest line in another font", () => {
    const pears = {
      text: "ten letter and more",
      flows: true,
      breaks: [11],
      widths: [96, 88],
      box: { x: 0, y: 0, width: 96, height: 48 },
    };
    // Ten letters are 100 wide here, and spaced to fill what they had.
    const [style] = bases([text(pears)]);
    expect(style?.whiteSpace).toBeUndefined();
    expect(Number(style?.letterSpacing)).toBeGreaterThan(0);
    expect(Number(style?.width)).toBeGreaterThan(102);
    expect(Number(style?.width)).toBeLessThan(105.7);
  });
  it("draws a shadow as soft as it was: the filter counts in deviations", () => {
    const [style] = bases([text({ shadow: { x: 0, y: 6, blur: 12, color: "#00000066" } })]);
    expect(style?.filter).toMatchObject({ dropShadow: { y: 6, blur: 6 } });
  });
  it("keeps the middle of centred text", () => {
    const [style] = bases([text({ align: "center", text: "Hi" })]);
    expect(Number(style?.left) + Number(style?.width) / 2).toBeCloseTo(45);
  });
  it("makes a page that the document accepts, with groups, pictures and locks", () => {
    const doc = createDocument({ name: "Test" });
    const [font] = Object.keys(doc.dna.font);
    const real: BuildContext = {
      ...context,
      font: (p) => ({ ...context.font(p), token: `font.${font}` }),
    };
    const made = pageOps(
      page([
        {
          kind: "picture",
          box: { x: 0, y: 0, width: 400, height: 300 },
          picture: "p1",
          crop: { x: 0.5, y: 0, width: 0.5, height: 1 },
          locked: true,
        },
        {
          kind: "group",
          name: "Card",
          box: { x: 10, y: 10, width: 100, height: 50 },
          opacity: 0.5,
          blend: "multiply",
          shadow: { x: 0, y: 4, blur: 900, color: "#00000080" },
          children: [
            text({
              rotate: 30,
              runs: [{ start: 0, end: 2, weight: 650, href: "javascript:alert(1)", color: "#F00" }],
            }),
          ],
        },
        { kind: "picture", box: { x: 0, y: 0, width: 4, height: 3 }, picture: "gone" },
      ]),
      real,
      { slug: "leaflet", position: { x: 0, y: 0 } },
    );
    expect(made.missing).toBe(1);
    const ops = [{ type: "asset.add" as const, params: { asset: photo } }, ...made.ops];
    const result = commit(doc, ops, { actor: "user" });
    expect(result.ok ? null : result.error).toBeNull();
    if (!result.ok) return;
    expect(validateDocument(result.doc).ok).toBe(true);
    const locked = Object.values(result.doc.nodes).filter((n) => n.locked);
    expect(locked.map((n) => n.type)).toEqual(["image"]);
    expect(JSON.stringify(result.doc)).not.toContain("javascript:");
  });
  it("cuts a page with thousands of elements into steps the document takes", () => {
    const parts = Array.from({ length: 3200 }, (_, i) =>
      text({ text: `T${i}`, box: { x: i % 300, y: i % 200, width: 10, height: 10 } }),
    );
    const { ops } = pageOps(page(parts), context, { slug: "many" });
    const children = (o: (typeof ops)[number]) =>
      (o.params as { node?: { children?: unknown[] } }).node?.children?.length ?? 0;
    expect(Math.max(...ops.map(children))).toBeLessThanOrEqual(500);
  });
  it("places one thing as itself and several in a frame", () => {
    const one = elementOf({ ...page([text()]), background: null }, context);
    expect(one?.node.type).toBe("text");
    const two = elementOf({ ...page([text(), text({ text: "B" })]), background: null }, context);
    expect(two?.node).toMatchObject({ type: "frame", name: "Leaflet" });
  });
});

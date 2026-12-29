/** What fills a slot, in the formats that leave Rune. The print PDF is made from the drawing. */
import type { NodeSpec, Operation } from "@rune/document";
import { describe, expect, it } from "vitest";
import { exportPageSvg, exportSite, type RenderElement, renderNode } from "../src/index.ts";
import { apply } from "./fixture.ts";
import { slotDocument } from "./slots-fixture.ts";

const whole = slotDocument();
const [pageId = ""] = whole.pageOrder;
const op = (type: string, params: Record<string, unknown>) => ({ type, params }) as Operation;

/** The page as a frame with nothing but one of the copies on it. */
const only = (id: string) =>
  apply(whole, [
    op("page.update", { pageId, artboard: { width: 400, height: 300 } }),
    ...(whole.nodes.n_section01?.children ?? [])
      .filter((child) => child !== id)
      .map((nodeId) => op("node.delete", { nodeId })),
  ]);

/** A box for every element, by measurement key. */
function boxesOf(doc: typeof whole) {
  const boxes: Record<string, { x: number; y: number; width: number; height: number }> = {};
  const visit = (el: RenderElement | string, instance: string) => {
    if (typeof el === "string") return;
    const own = el.attrs["data-rune-id"];
    const part = el.attrs["data-rune-part"];
    const at = own ?? instance;
    const y = Object.keys(boxes).length * 20;
    if (own || part) boxes[own ?? `${at}/${part}`] = { x: 0, y, width: 200, height: 20 };
    for (const child of el.children) visit(child, at);
  };
  const el = renderNode(doc, "n_section01", { mode: "canvas" });
  if (el) visit(el, "");
  return boxes;
}

const drawn = (doc: typeof whole, assets?: Parameters<typeof exportPageSvg>[2]) => {
  const result = exportPageSvg(doc, pageId, { ...assets, boxes: boxesOf(doc) });
  if (!result.ok) throw new Error(result.reason);
  return result.svg;
};
const site = (doc: typeof whole) => {
  const page = exportSite(doc).files.get("index.html") as string;
  return page.slice(page.indexOf("<body")).replace(/<script[\s\S]*?<\/script>/g, "");
};
const words = (markup: string) =>
  [...markup.matchAll(/>([^<>]+)</g)].map((m) => m[1]?.trim()).filter(Boolean);

// A drawing holds its elements in the order they are painted: a see-through one after the others.
describe.each([
  ["drawing (SVG, print PDF)", (doc: typeof whole) => drawn(doc), true],
  ["website", site, false],
] as const)("slots in a %s", (_, made, painted) => {
  const order = (...all: string[]) => (painted ? [all[0], all[2], all[1]] : all);
  it("shows what fills a slot, in place of the component's own content", () => {
    expect(words(made(only("n_filled001")))).toEqual(order("Title", "Mine", "Mine too"));
  });
  it("shows the component's own content in an empty slot", () => {
    expect(words(made(only("n_plain0001")))).toEqual(["Title", "Usual", "Usual button"]);
  });
  it("shows a component inside a slot of another component", () => {
    expect(words(made(only("n_tagged001")))).toEqual(["Title", "New"]);
    expect(words(made(only("n_paneltwo1")))).toEqual(order("Title", "Other words", "Panel button"));
  });
});

it("draws a cropped picture in a slot exactly as beside it", () => {
  const picture = (id: string): NodeSpec => ({
    type: "image",
    id,
    props: {
      assetId: "a_photo0001",
      crop: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
    },
  });
  const storage = { key: "local/1", mime: "image/png", width: 400, height: 40, bytes: 3 };
  const base = apply(only("n_filled001"), [
    op("asset.add", {
      asset: {
        id: "a_photo0001",
        kind: "image",
        name: "Photo",
        origin: "upload",
        storage: { ...storage, sha256: "a".repeat(64) },
      },
    }),
  ]);
  const inside = apply(base, [
    op("node.insert", {
      parentId: "n_filled001",
      node: { ...picture("n_photo0001"), fills: "n_slot00001" },
    }),
  ]);
  const beside = apply(base, [
    op("node.insert", { parentId: "n_section01", node: picture("n_photo0001") }),
  ]);
  const assets = new Map([
    ["a_photo0001", { bytes: new Uint8Array([1, 2, 3]), fileName: "photo.png" }],
  ]);
  const images = (doc: typeof whole) => drawn(doc, { assets }).match(/<image[^>]*>/g);
  expect(images(inside)).toHaveLength(1);
  expect(images(inside)).toEqual(images(beside));
});

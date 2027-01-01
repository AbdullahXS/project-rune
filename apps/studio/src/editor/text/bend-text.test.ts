// @vitest-environment node
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { VectorAssetSchema } from "@rune/document";
import { FontBook } from "@rune/print";
import { beforeEach, expect, it, vi } from "vitest";
import { bentAsset } from "./bend-text.ts";
import { type BentText, bentOf } from "./bent.ts";

vi.mock("../export/print-export.ts", () => ({}));
vi.mock("../export/layout.ts", () => ({}));

const file = createRequire(import.meta.url).resolve(
  "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2",
);
let book: FontBook;
beforeEach(() => {
  book = new FontBook();
  book.add({ family: "Geist", bytes: new Uint8Array(readFileSync(file)), weight: [100, 900] });
});
const text: BentText = {
  words: "IIIIIIIII",
  bend: 0,
  font: "body",
  size: 40,
  weight: 400,
  spacing: 0,
  italic: false,
  colour: "#112233",
};
/** The letters as points, each letter with its lowest and highest one. */
const letters = (more: Partial<BentText>) => {
  const made = bentAsset({ ...text, ...more }, book, "Geist");
  if (!("asset" in made)) throw new Error(made.reason);
  const { asset } = made;
  expect(VectorAssetSchema.parse(asset)).toEqual(asset);
  const shapes = asset.rootIds.map((id) => {
    const node = asset.nodes[id]!;
    const n = (node.type === "path" ? node.d : "").match(/-?[\d.]+/g)!.map(Number);
    const points = n.flatMap((x, i) => (i % 2 ? [] : [[x, n[i + 1]!] as const]));
    const middle = (k: 0 | 1) => points.reduce((sum, p) => sum + p[k], 0) / points.length;
    return { points, x: middle(0), y: middle(1) };
  });
  return { asset, shapes, width: asset.viewBox[2], height: asset.viewBox[3] };
};

it("stands on a straight line without a bend, and fills its frame", () => {
  const { shapes, height } = letters({});
  expect(shapes).toHaveLength(9);
  for (const s of shapes) expect(s.y).toBeCloseTo(shapes[0]!.y, 2);
  const ys = shapes.flatMap((s) => s.points.map((p) => p[1]));
  expect(Math.min(...ys)).toBeCloseTo(0, 1);
  expect(Math.max(...ys)).toBeCloseTo(height, 1);
});

it("arches up or sags down, the same on both sides", () => {
  const up = letters({ bend: 50 }).shapes;
  expect(up[4]!.y).toBeLessThan(up[0]!.y);
  expect(up[0]!.y).toBeCloseTo(up[8]!.y, 0);
  const down = letters({ bend: -50 }).shapes;
  expect(down[4]!.y).toBeGreaterThan(down[0]!.y);
});

it("closes to a circle, with a gap between its end and its start", () => {
  const { shapes, width, height } = letters({ bend: 100 });
  expect(width / height).toBeGreaterThan(0.85);
  expect(width / height).toBeLessThan(1.15);
  const [cx, cy] = [width / 2, height / 2];
  const far = shapes.map((s) => Math.hypot(s.x - cx, s.y - cy));
  expect(Math.max(...far) - Math.min(...far)).toBeLessThan(width * 0.1);
  const gap = Math.hypot(shapes[8]!.x - shapes[0]!.x, shapes[8]!.y - shapes[0]!.y);
  const step = Math.hypot(shapes[1]!.x - shapes[0]!.x, shapes[1]!.y - shapes[0]!.y);
  expect(gap).toBeGreaterThan(step);
});

it("keeps what it was made of, so that it can be changed", () => {
  const { asset } = letters({ words: "Bread & butter", bend: 30, italic: true, spacing: 2 });
  const { recipe } = asset;
  expect(bentOf(asset)).toEqual({
    ...text,
    words: "Bread & butter",
    bend: 30,
    italic: true,
    spacing: 2,
  });
  expect(recipe?.generator).toBe("bent-text");
  expect(bentOf({})).toBeNull();
  // What a file claims is not believed.
  const odd = { ...recipe!, settings: { ...recipe!.settings, bend: 900 } };
  expect(bentOf({ ...asset, recipe: odd })).toBeNull();
});

it("follows a brand colour, and says when a letter is missing", () => {
  const brand = { token: "color.primary" } as const;
  const { asset } = letters({ colour: brand });
  expect(
    Object.values(asset.nodes).every((n) => JSON.stringify(n.fill) === JSON.stringify(brand)),
  ).toBe(true);
  expect(bentOf(asset)?.colour).toEqual(brand);
  const made = bentAsset({ ...text, words: "漢" }, book, "Geist");
  expect("reason" in made && made.reason).toContain("font");
});

it("says that it cannot set words from right to left", () => {
  const made = bentAsset({ ...text, words: "שלום" }, book, "Geist");
  expect("reason" in made && made.reason).toContain("right to left");
});

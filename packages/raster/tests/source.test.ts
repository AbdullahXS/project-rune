import { describe, expect, it } from "vitest";
import {
  Editor,
  fromPixels,
  LayerReader,
  openLayers,
  type Picture,
  picture,
  pixelLayer,
  Refusal,
  saveLayers,
  sourceOf,
  type TextSpec,
  wholeMatrix,
} from "../src/index.ts";
import type { PixelLayer } from "../src/model.ts";
import { type OpenedPsd, readPsd, writePsd } from "../src/psd.ts";
import { drawn, layerOf, one, pictureOf } from "./helpers.ts";

const at = (e: Editor, x: number, y: number) => [...e.render(one(x, y), 0)];
/** Fine stripes, which do not survive being made small. */
const stripes = () =>
  picture(80, 80, [layerOf(80, 80, (x) => (x % 4 < 2 ? [255, 255, 255] : [0, 0, 0]))]);
const base = () => new Editor(pictureOf(200, 200, () => [0, 0, 255]));
const scaled = (e: Editor, k: number) => {
  const box = e.placeStart();
  const { x, y, width, height } = box;
  e.place({
    kind: "corners",
    from: box,
    points: [
      { x, y },
      { x: x + width * k, y },
      { x: x + width * k, y: y + height * k },
      { x, y: y + height * k },
    ],
  });
  e.placeEnd(true);
};
const layer = (e: Editor) => e.picture.layers[e.active] as PixelLayer;

describe("a picture inside a layer", () => {
  it("can be made small and large again without losing anything", () => {
    const e = base();
    e.addNested("Stripes", stripes(), 40, 40);
    const before = e.render(e.frame, 0);
    scaled(e, 0.25);
    expect(at(e, 45, 45)[0]).toBeGreaterThan(90);
    expect(at(e, 45, 45)[0]).toBeLessThan(165);
    scaled(e, 4);
    expect(e.render(e.frame, 0)).toEqual(before);
    // Its pixels are those of the picture inside, not a copy.
    expect(sourceOf(layer(e))?.kind).toBe("picture");
  });
  it("takes a layer with its mask, filters and group, and looks the same", () => {
    const e = base();
    e.addPixels(
      "Red",
      fromPixels(
        drawn(60, 60, () => [255, 0, 0]),
        { x: 0, y: 0, width: 60, height: 60 },
        4,
      ),
      30,
      50,
    );
    e.setFilters(e.active, [
      { type: "outline", on: true, color: "#ffffff", opacity: 1, size: 5, position: "outside" },
    ]);
    e.selectShape("ellipse", { x: 30, y: 50, width: 60, height: 60 }, { how: "replace" });
    e.addMask("selection");
    e.selectNone();
    e.setLayer(e.active, { opacity: 0.5 }, "Opacity");
    e.group([e.active]);
    const before = e.render(e.frame, 0);
    e.nest(e.active);
    const inner = e.nested(e.active);
    expect(
      Object.values(inner?.picture.layers ?? {})
        .map((l) => l.kind)
        .sort(),
    ).toEqual(["group", "pixels"]);
    const after = e.render(e.frame, 0);
    let most = 0;
    for (let i = 0; i < before.length; i++)
      most = Math.max(most, Math.abs((before[i] as number) - (after[i] as number)));
    expect(most).toBeLessThanOrEqual(2);
    e.undo();
    expect(e.render(e.frame, 0)).toEqual(before);
  });
  it("shows what was changed inside, where it stands", () => {
    const e = base();
    e.addNested("Inside", picture(20, 20, [layerOf(20, 20, () => [255, 0, 0])]), 100, 100);
    const id = e.active;
    scaled(e, 2);
    const inside = e.nested(id) as { picture: Picture; active: string };
    const inner = new Editor(inside.picture, inside.active);
    inner.selectShape("rectangle", { x: 10, y: 0, width: 10, height: 20 }, { how: "replace" });
    inner.fill("#00ff00");
    e.setNested(id, inner.picture, inner.active);
    expect(at(e, 105, 120)).toEqual([255, 0, 0, 255]);
    expect(at(e, 135, 120)).toEqual([0, 255, 0, 255]);
    // What was selected inside is not kept.
    expect(e.nested(id)?.picture.selection).toBeNull();
  });
  it("ends when the layer is painted on, and is there again after undo", () => {
    const e = base();
    e.addNested("Stripes", stripes(), 40, 40);
    e.fill("#ff0000");
    expect(e.nested(e.active)).toBeNull();
    e.undo();
    expect(e.nested(e.active)).not.toBeNull();
  });
  it("nests only so deep", () => {
    const e = base();
    for (let i = 0; i < 5; i++) e.nest(e.active);
    expect(() => e.nest(e.active)).toThrow(Refusal);
  });
});

const SPEC: TextSpec = {
  text: "Hello\nthere",
  family: "Open Sans",
  weight: 600,
  italic: true,
  size: 24,
  color: "#336699",
  align: "centre",
  leading: 1.5,
  spacing: 50,
  width: null,
};
/** Stands in for the fonts: a block where the words are. */
const words = (x = 20, y = 30) => ({
  data: drawn(50, 40, () => [51, 102, 153]),
  at: { x, y, width: 50, height: 40 },
  matrix: [1, 0, 0, 1, x + 25, y] as const,
});

describe("words", () => {
  it("stay words when they are moved, stretched and changed", () => {
    const e = base();
    e.setText(null, SPEC, words());
    const id = e.active;
    expect(layer(e).name).toBe("Hello there");
    e.nudge(10, 5);
    const moved = sourceOf(layer(e));
    expect(moved && wholeMatrix(layer(e), moved)).toEqual([1, 0, 0, 1, 55, 35]);
    scaled(e, 2);
    const now = sourceOf(layer(e));
    expect(now).toMatchObject({ kind: "text", rough: true, text: SPEC });
    // Its left upper corner stood still at 30, 35; its anchor is 25 to the right of it.
    const [a, b, c, d, x, y] = wholeMatrix(layer(e), now as NonNullable<typeof now>);
    expect([a, b, c, d].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([2, 0, 0, 2]);
    expect([Math.round(x), Math.round(y)]).toEqual([80, 35]);
    const steps = e.history.labels.length;
    e.sharpenText(id, { ...words(30, 35), matrix: [2, 0, 0, 2, 80, 35] });
    expect(e.history.labels).toHaveLength(steps);
    expect(sourceOf(layer(e))).not.toHaveProperty("rough");
    e.setText(id, { ...SPEC, text: "Bye" }, words(), "typing");
    e.setText(id, { ...SPEC, text: "Bye bye" }, words(), "typing");
    expect(e.history.labels).toHaveLength(steps + 1);
    expect(layer(e).name).toBe("Bye bye");
    e.fill("#000000");
    expect(sourceOf(layer(e))).toBeNull();
  });
  it("are refused when they are not such", () => {
    expect(() => base().setText(null, { ...SPEC, size: Number.NaN }, words())).toThrow();
  });
});

describe("in files", () => {
  const scene = () => {
    const e = base();
    e.setText(null, SPEC, words());
    e.nudge(3, 4);
    const inner = new Editor(stripes());
    inner.setText(null, { ...SPEC, text: "Inside" }, words(5, 5));
    e.addNested("Smart", inner.picture, 60, 70);
    scaled(e, 0.5);
    return e;
  };
  const named = (p: Picture) =>
    Object.fromEntries(Object.values(p.layers).map((l) => [l.name, l as PixelLayer]));
  const same = (a: Editor, b: Picture, by: number) => {
    const x = a.render(a.frame, 0);
    const y = new Editor(b).render(a.frame, 0);
    let most = 0;
    for (let i = 0; i < x.length; i++)
      most = Math.max(most, Math.abs((x[i] as number) - (y[i] as number)));
    expect(most).toBeLessThanOrEqual(by);
  };

  it("survives the layers file, however deep", async () => {
    const e = scene();
    const back = await openLayers(await saveLayers(e.picture, e.active, null), null);
    if (!back.ok) throw new Error(back.message);
    same(e, back.picture, 0);
    const found = named(back.picture);
    expect(sourceOf(found["Hello there"])).toMatchObject({ kind: "text", text: SPEC });
    const smart = sourceOf(found.Smart);
    if (smart?.kind !== "picture") throw new Error("No picture inside");
    expect(sourceOf(named(smart.picture).Inside)).toMatchObject({ kind: "text" });
    // And it is still whole: large again it has its stripes.
    const again = new Editor(back.picture, found.Smart?.id);
    scaled(again, 2);
    expect(at(again, 100, 145)[0]).toBe(255);
    expect(at(again, 102, 145)[0]).toBe(0);
  });
  it("survives a Photoshop file, as text layers and smart objects", () => {
    const e = scene();
    const { bytes, notes } = writePsd(e.picture, e.reader);
    expect(notes).toEqual([]);
    const back: OpenedPsd = readPsd(bytes);
    expect(back.notes).toEqual([]);
    same(e, back.picture, 1);
    const found = named(back.picture);
    const text = sourceOf(found["Hello there"]);
    const { family: _, weight: __, italic: ___, ...rest } = SPEC;
    expect(text).toMatchObject({ kind: "text", text: rest });
    // With its style, as files name fonts; the app takes that apart.
    expect(text?.kind === "text" && text.text.family).toBe("OpenSans-SemiBoldItalic");
    const was = wholeMatrix(
      named(e.picture)["Hello there"] as PixelLayer,
      sourceOf(named(e.picture)["Hello there"]) as never,
    );
    const now = wholeMatrix(found["Hello there"] as PixelLayer, text as never);
    const off = now.map((v, i) => Math.abs(v - (was[i] as number)));
    expect(Math.max(...off)).toBeLessThan(0.001);
    const again = new Editor(back.picture, found.Smart?.id);
    scaled(again, 2);
    expect(at(again, 100, 145)[0]).toBe(255);
    expect(at(again, 102, 145)[0]).toBe(0);
  });
  it("is refused when a file nests without end or lies about its layers", async () => {
    const e = scene();
    const file = new Uint8Array(await (await saveLayers(e.picture, e.active, null)).arrayBuffer());
    const length = new DataView(file.buffer).getUint32(8, true);
    const header = JSON.parse(new TextDecoder().decode(file.subarray(12, 12 + length)));
    const packed = async (change: (h: typeof header) => void) => {
      const h = structuredClone(header);
      change(h);
      const text = new TextEncoder().encode(JSON.stringify(h));
      const head = file.slice(0, 12);
      new DataView(head.buffer).setUint32(8, text.length, true);
      return openLayers(new Blob([head, text, file.subarray(12 + length)]), null);
    };
    type L = { name: string; source?: { layers: L[]; root: string[]; width: number } };
    const smart = (h: { layers: L[] }) => h.layers.find((l) => l.name === "Smart") as Required<L>;
    expect((await packed(() => {})).ok).toBe(true);
    const deep = await packed((h) => {
      let now = smart(h);
      for (let i = 0; i < 12; i++) {
        const copy = structuredClone(now);
        now.source.layers.push({ ...copy, id: `deep${i}` } as L);
        now.source.root.push(`deep${i}`);
        now = now.source.layers.at(-1) as Required<L>;
      }
    });
    expect(deep.ok).toBe(false);
    const huge = await packed((h) => {
      smart(h).source.width = 1e9;
    });
    expect(huge.ok).toBe(false);
    expect((await packed((h) => void smart(h).source.root.push("nobody"))).ok).toBe(false);
  });
  it("still reads a picture whose inner file is damaged", () => {
    const e = base();
    e.addNested("Smart", stripes(), 10, 10);
    const { bytes } = writePsd(e.picture, e.reader);
    // The second file in it begins with the same letters; one letter wrong and it is none.
    const text = Buffer.from(bytes);
    const second = text.indexOf("8BPS", 100);
    expect(second).toBeGreaterThan(0);
    bytes[second + 5] = 99;
    const back = readPsd(bytes);
    expect(Object.values(back.picture.layers).map((l) => l.name)).toContain("Smart");
    expect(new LayerReader(() => back.picture).bytes).toBe(0);
    expect(back.waiting.length + back.notes.length).toBeGreaterThan(0);
  });
});

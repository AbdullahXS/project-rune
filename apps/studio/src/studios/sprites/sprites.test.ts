import { createDocument, type ImageAsset, sequentialIds, validateDocument } from "@rune/document";
import { blank, type Frame, makeSheet, SHEET, stamp, takeFrames } from "@rune/sprites";
import { describe, expect, it } from "vitest";
import { createEditorStore } from "../../store/editor-store.ts";
import { statedSize } from "./files.ts";
import { animationOps, sheetOf, sheetOps } from "./model.ts";

const ids = sequentialIds("t");
const picture = (width: number, height: number): ImageAsset => ({
  id: ids("a"),
  kind: "image",
  name: "Sheet",
  origin: "generated",
  storage: { key: "local/x", mime: "image/png", bytes: 9, width, height, sha256: "0".repeat(64) },
});
const start = () =>
  createEditorStore({ doc: createDocument({ name: "Sprites" }), save: async () => {} });
const dot = (x: number): Frame => {
  const pixels = blank(8, 8);
  const one = blank(1, 1);
  one.data.set([10, 20, 30, 255]);
  stamp(pixels, one, x, 3);
  return { name: `dot ${x}`, duration: 100 + x, pixels };
};

describe("sprites in the project", () => {
  it("a sheet keeps its frames through saving, updating and undo", () => {
    const store = start();
    const made = makeSheet([dot(1), dot(5)], SHEET)!;
    const asset = picture(made.pixels.width, made.pixels.height);
    const animations = [{ name: "dot", from: 0, to: 1 }];
    const ops = sheetOps(asset, sheetOf(made.frames, animations));
    expect(store.getState().dispatch(ops, { label: "Add" }).ok).toBe(true);
    const loaded = validateDocument(JSON.parse(JSON.stringify(store.getState().doc)));
    if (!loaded.ok) throw new Error("not valid");
    const back = loaded.doc.assets[asset.id] as ImageAsset;
    const frames = takeFrames(made.pixels, back.sheet!.frames);
    expect(frames.map((f) => [f.name, f.duration])).toEqual([
      ["dot 1", 101],
      ["dot 5", 105],
    ]);
    expect([...frames[1]!.pixels.data]).toEqual([...dot(5).pixels.data]);

    const next = makeSheet([dot(1), dot(5), dot(7)], SHEET)!;
    const update = sheetOps(picture(9, 9), sheetOf(next.frames, []), back);
    expect(store.getState().dispatch(update, { label: "Update" }).ok).toBe(true);
    const now = store.getState().doc.assets[asset.id] as ImageAsset;
    expect(now.sheet?.frames).toHaveLength(3);
    store.getState().undo();
    expect((store.getState().doc.assets[asset.id] as ImageAsset).sheet?.frames).toHaveLength(2);
  });

  it("an animation shows each frame for its time and stores equal ones once", async () => {
    const store = start();
    const frames = [dot(1), dot(5), dot(1)];
    const sizes: number[] = [];
    const { ops, compositionId } = await animationOps("Dots", frames, async ({ pixels }) => {
      sizes.push(pixels.width);
      return picture(pixels.width, pixels.height);
    });
    expect(store.getState().dispatch(ops, { label: "Animate" }).ok).toBe(true);
    // Enlarged by a whole number.
    expect(sizes).toEqual([256, 256]);
    const comp = store.getState().doc.compositions?.[compositionId];
    const layers = comp!.layerOrder.map((id) => comp!.layers[id]!);
    expect(layers.map((l) => [l.start, l.end])).toEqual([
      [0, 0.101],
      [0.101, 0.206],
      [0.206, 0.307],
    ]);
    expect(comp!.duration).toBeCloseTo(0.307);
    expect(validateDocument(JSON.parse(JSON.stringify(store.getState().doc))).ok).toBe(true);
    store.getState().undo();
    expect(store.getState().doc.compositions?.[compositionId]).toBeUndefined();
  });

  it("reads the size of a picture before decoding it", () => {
    const png = new Uint8Array(40);
    png.set([137, 80, 78, 71, 13, 10, 26, 10]);
    new DataView(png.buffer).setUint32(16, 90000);
    new DataView(png.buffer).setUint32(20, 3);
    expect(statedSize(png)).toEqual({ width: 90000, height: 3 });
    const gif = new Uint8Array(40);
    gif.set([71, 73, 70, 56, 57, 97, 5, 1, 7, 0]);
    expect(statedSize(gif)).toEqual({ width: 261, height: 7 });
    expect(statedSize(new Uint8Array(40))).toBeNull();
    expect(statedSize(new Uint8Array(3))).toBeNull();
  });
});

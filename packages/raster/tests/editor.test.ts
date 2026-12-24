import { describe, expect, it } from "vitest";
import {
  type BRUSHES,
  cornersOf,
  Editor,
  neutral,
  newFilter,
  openLayers,
  patchOf,
  picture,
  type Rect,
  readRect,
  type Surface,
  saveLayers,
  turned,
} from "../src/index.ts";
import { Mips } from "../src/mips.ts";
import { BRUSHES as presets } from "../src/paint/brush.ts";
import { changed, contentBounds, fromPixels, tileKey, Writer } from "../src/surface.ts";
import { bake } from "../src/transform.ts";
import { drawn, layerOf, mulberry, one, pictureOf } from "./helpers.ts";

const at = (e: Editor, x: number, y: number) => [...e.render(one(x, y), 0)];
const scene = (x: number, y: number) => [x % 256, y % 256, (x + y) % 256];
const s = (x: number, y: number) => ({ x, y, pressure: 1, tiltX: 0, tiltY: 0 });
type Brush = (typeof BRUSHES)[number];
const hard = { ...(presets[1] as Brush), size: 40, smoothing: 0 };

describe("surfaces", () => {
  it("share the tiles an edit did not touch", () => {
    const a = fromPixels(drawn(1000, 1000, scene), { x: 0, y: 0, width: 1000, height: 1000 }, 4);
    const w = new Writer(a);
    w.write({ x: 300, y: 300, width: 2, height: 2 }, new Uint8ClampedArray(16).fill(9));
    const b = w.done();
    expect(changed(a, b)).toHaveLength(1);
    expect(b.tiles.get(tileKey(0, 0))).toBe(a.tiles.get(tileKey(0, 0)));
    expect(readRect(a, one(300, 300))[0]).toBe(300 % 256);
    expect(readRect(b, one(300, 300))[0]).toBe(9);
  });
  it("hold nothing where nothing is, also left of the origin", () => {
    const px = drawn(10, 10, () => [1, 2, 3]);
    const a = fromPixels(px, { x: -700, y: -20, width: 10, height: 10 }, 4);
    expect(a.tiles.size).toBe(1);
    expect(contentBounds(a)).toEqual({ x: -700, y: -20, width: 10, height: 10 });
  });
});

describe("history", () => {
  it("keeps only changed tiles, and one step for a drag", () => {
    const e = new Editor(pictureOf(2000, 2000, scene));
    const before = e.bytes.picture;
    e.strokeStart(hard, { kind: "paint", color: [1, 0, 0] }, { label: "Brush" });
    e.strokeMove([s(100, 100)]);
    e.strokeEnd();
    expect(e.bytes.history).toBeLessThan(before / 20);
    e.addAdjust(neutral("exposure"));
    const id = e.active;
    for (let i = 1; i < 6; i++)
      e.setAdjust(id, { type: "exposure", exposure: i / 5, offset: 0, gamma: 1 }, "drag");
    expect(e.history.labels).toEqual(["Open", "Brush", "Exposure", "Exposure"]);
    e.undo();
    e.undo();
    expect(e.picture.root).toHaveLength(1);
    e.goTo(0);
    expect(at(e, 100, 100)).toEqual([100, 100, 200, 255]);
    e.goTo(3);
    expect(e.active).toBe(id);
  });
  it("lets the oldest steps go when they weigh too much", () => {
    const e = new Editor(pictureOf(1024, 1024, scene), undefined, "Open", 10_000_000);
    for (let i = 0; i < 8; i++) e.fill(i % 2 ? "#ff0000" : "#00ff00");
    expect(e.history.labels.length).toBeLessThan(5);
    expect(e.bytes.history).toBeLessThan(14_500_000);
  });
  it("says where the picture changed", () => {
    const e = new Editor(pictureOf(1000, 1000, scene));
    const told: unknown[] = [];
    e.onDirty = (r) => told.push(r);
    e.redEye({ x: 500, y: 500 }, 10, 1);
    e.selectAll();
    expect(told.at(-1)).toEqual([]);
    e.addLayer();
    expect(told.at(-1)).toBeNull();
  });
});

describe("layers", () => {
  it("group, move, duplicate, merge and flatten without a visible change", () => {
    const e = new Editor(pictureOf(300, 300, scene));
    e.addLayer();
    e.fill("#ff0000", { opacity: 0.5 });
    e.setLayer(e.active, { blend: "multiply", opacity: 0.7 }, "Blend");
    const all = { x: 0, y: 0, width: 300, height: 300 };
    const want = e.render(all, 0);
    const near = () => e.render(all, 0).every((v, i) => Math.abs(v - (want[i] as number)) <= 2);
    const [below, top] = e.picture.root as [string, string];
    e.group([below, top]);
    expect(near()).toBe(true);
    e.ungroup(e.active);
    expect(near()).toBe(true);
    e.duplicate(top);
    e.removeLayers([e.active]);
    expect(near()).toBe(true);
    e.mergeDown(top);
    expect(e.picture.root).toHaveLength(1);
    expect(near()).toBe(true);
    e.undo();
    e.flatten();
    expect(near()).toBe(true);
    e.undo();
    e.move(below, null, 2);
    expect(e.picture.root).toEqual([top, below]);
    expect(at(e, 9, 20)).toEqual([9, 20, 29, 255]);
  });
});

describe("transforms", () => {
  const e0 = () =>
    new Editor(
      picture(300, 200, [layerOf(300, 200, (x, y) => (x < 150 ? [200, y, 0] : [0, y, 200]))]),
    );
  it("whole-pixel moves and quarter turns are exact and come back", () => {
    const e = e0();
    const all = { x: 0, y: 0, width: 300, height: 200 };
    const want = e.render(all, 0);
    e.nudge(7, -3);
    expect(at(e, 107, 50)).toEqual([200, 53, 0, 255]);
    e.nudge(-7, 3);
    e.turn("right");
    expect([e.picture.width, e.picture.height]).toEqual([200, 300]);
    expect(at(e, 199, 10)).toEqual([200, 0, 0, 255]);
    e.turn("left");
    e.turn("across");
    e.turn("across");
    e.turn("half");
    e.turn("half");
    expect(e.render(all, 0)).toEqual(want);
  });
  it("scales down smoothly and up without ringing past the content", () => {
    const e = new Editor(
      pictureOf(400, 400, (x, y) => ((x + y) % 2 ? [255, 255, 255] : [0, 0, 0])),
    );
    e.imageSize(100, 100);
    const c = at(e, 50, 50);
    expect(Math.abs((c[0] as number) - 128)).toBeLessThan(6);
    const f = e0();
    f.imageSize(600, 400);
    expect(at(f, 100, 201)[0]).toBe(200);
    expect(Math.abs((at(f, 100, 201)[1] as number) - 100)).toBeLessThan(2);
  });
  it("perspective and warp put corners where they are asked to", () => {
    const l = layerOf(100, 100, (x, y) =>
      x < 50 ? (y < 50 ? [255, 0, 0] : [0, 255, 0]) : y < 50 ? [0, 0, 255] : [255, 255, 0],
    );
    const from = { x: 0, y: 0, width: 100, height: 100 };
    const quad = [
      { x: 20, y: 0 },
      { x: 80, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ] as const;
    const mips = new Mips();
    const read = (level: number, area: Rect) => mips.read("a", l.surface, 0, 0, level, area);
    for (const p of [
      { kind: "corners", from, points: quad } as const,
      { kind: "warp", from, points: patchOf(quad) } as const,
    ]) {
      const out = bake(read, l.surface, p);
      const v = (x: number, y: number) => [...readRect(out, one(x, y))];
      expect(v(30, 5)).toEqual([255, 0, 0, 255]);
      expect(v(70, 5)).toEqual([0, 0, 255, 255]);
      expect(v(5, 96)).toEqual([0, 255, 0, 255]);
      expect(v(95, 96)).toEqual([255, 255, 0, 255]);
      expect(v(5, 10)[3]).toBe(0);
    }
  });
  it("moves only the selected part", () => {
    const e = e0();
    e.selectShape("rectangle", { x: 0, y: 0, width: 50, height: 50 }, { how: "replace" });
    const box = e.placeStart();
    expect(box).toEqual({ x: 0, y: 0, width: 50, height: 50 });
    e.place({
      kind: "corners",
      from: box,
      points: cornersOf({ x: 200, y: 100, width: 50, height: 50 }),
    });
    expect(at(e, 210, 120)).toEqual([200, 20, 0, 255]);
    e.placeEnd(true);
    expect(at(e, 210, 120)).toEqual([200, 20, 0, 255]);
    expect(at(e, 10, 10)[3]).toBe(0);
    expect(e.picture.root).toHaveLength(1);
    expect(e.history.labels).toHaveLength(3);
    const f = e0();
    f.place({
      kind: "corners",
      from: f.placeStart(),
      points: cornersOf({ x: 9, y: 9, width: 9, height: 9 }),
    });
    f.placeEnd(false);
    expect(at(f, 200, 100)).toEqual([0, 100, 200, 255]);
  });
  it("crops, keeps or drops what is outside, and straightens", () => {
    const e = e0();
    e.crop({ x: 100, y: 50, width: 100, height: 100 });
    expect([e.picture.width, e.picture.height]).toEqual([100, 100]);
    expect(at(e, 0, 0)).toEqual([200, 50, 0, 255]);
    e.canvasSize(300, 200, { x: 0.5, y: 0.5 });
    expect(at(e, 10, 10)).toEqual([200, 10, 0, 255]);
    const d = e0();
    d.crop({ x: 100, y: 50, width: 100, height: 100 }, 0, true);
    d.canvasSize(300, 200, { x: 0.5, y: 0.5 });
    expect(at(d, 10, 10)[3]).toBe(0);
    const t = e0();
    t.crop({ x: 100, y: 50, width: 100, height: 100 }, 90);
    // A quarter turn clockwise around the middle of the crop.
    expect(at(t, 50, 10)[0]).toBe(200);
    expect(at(t, 50, 90)[2]).toBe(200);
    expect(() => e.canvasSize(20000, 10, { x: 0, y: 0 })).toThrow(/16384/);
  });
  it("turns by any angle around a point", () => {
    const p = turned({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 5 }, 90, 2);
    expect(p.points[0]?.x).toBeCloseTo(15);
    expect(p.points[0]?.y).toBeCloseTo(-5);
  });
});

describe("layer files", () => {
  const make = () => {
    const next = mulberry(4);
    const grain = () => [next() * 255, next() * 255, next() * 255];
    const original = fromPixels(drawn(600, 500, grain), { x: 0, y: 0, width: 600, height: 500 }, 4);
    const p = picture(600, 500, [{ ...layerOf(1, 1, () => [0, 0, 0]), surface: original }]);
    const e = new Editor(p);
    e.setFilters(e.active, [newFilter("unsharp")]);
    e.strokeStart(hard, { kind: "paint", color: [1, 0, 0] }, { label: "Brush" });
    e.strokeMove([s(100, 100)]);
    e.strokeEnd();
    e.selectShape("ellipse", { x: 50, y: 50, width: 300, height: 300 }, { how: "replace" });
    e.addAdjust({ type: "exposure", exposure: 1, offset: 0, gamma: 1 });
    e.addGroup();
    return { e, original };
  };
  const all = { x: 0, y: 0, width: 600, height: 500 };
  it("open as they were saved, and name the original instead of storing it", async () => {
    const { e, original } = make();
    const file = await saveLayers(e.picture, e.active, original);
    expect(file.size).toBeLessThan((await saveLayers(e.picture, e.active, null)).size / 3);
    const back = await openLayers(file, original);
    if (!back.ok) throw new Error(back.message);
    expect(new Editor(back.picture).render(all, 0)).toEqual(e.render(all, 0));
    expect(back.active).toBe(e.active);
    expect(back.picture.root).toEqual(e.picture.root);
  });
  it("refuse damage of every kind", async () => {
    const { e, original } = make();
    const good = new Uint8Array(
      await (await saveLayers(e.picture, e.active, original)).arrayBuffer(),
    );
    const broken = async (change: (b: Uint8Array) => Uint8Array, from: Surface | null = original) =>
      (await openLayers(new Blob([change(good.slice()) as BlobPart]), from)).ok;
    expect(await broken((b) => b)).toBe(true);
    expect(await broken((b) => b, null)).toBe(false);
    expect(await broken((b) => b.subarray(0, b.length - 10))).toBe(false);
    expect(await broken((b) => b.subarray(5))).toBe(false);
    expect(await broken(() => new Uint8Array(3))).toBe(false);
    const text = (from: string, to: string) =>
      broken((b) => {
        const length = new DataView(b.buffer).getUint32(8, true);
        const head = new TextDecoder().decode(b.subarray(12, 12 + length)).replace(from, to);
        const bytes = new TextEncoder().encode(head);
        const out = new Uint8Array(12 + bytes.length + b.length - 12 - length);
        out.set(b.subarray(0, 12));
        new DataView(out.buffer).setUint32(8, bytes.length, true);
        out.set(bytes, 12);
        out.set(b.subarray(12 + length), 12 + bytes.length);
        return out;
      });
    expect(await text('"width":600', '"width":600')).toBe(true);
    expect(await text('"width":600', '"width":600000')).toBe(false);
    expect(await text('"root":["', '"root":["zz","')).toBe(false);
    expect(await text('"children":[]', `"children":["${e.active}"]`)).toBe(false);
    expect(await text('"exposure":1', '"exposure":1e9')).toBe(false);
  });
});

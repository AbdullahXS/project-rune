import { commit, createComposition, createDocument, createLayer, type Layer } from "@rune/document";
import { describe, expect, it } from "vitest";
import { wavHeader, wavSamples } from "../src/audio/wav.ts";
import { exportLottie } from "../src/export/lottie.ts";

const comp = createComposition({ duration: 2, fps: 30, width: 400, height: 300 });

const box = createLayer(comp, "shape", {
  name: "Box",
  transform: {
    position: {
      v: [100, 100],
      keys: [
        { t: 0, v: [100, 100], out: [0.33, 0] },
        { t: 1, v: [300, 100], in: [0.67, 1] },
      ],
    },
    rotation: { v: 45 },
    opacity: { v: 0.5 },
  },
});
const star = createLayer(comp, "shape", {
  name: "Star",
  blend: "multiply",
  props: { shape: "star", size: { v: [100, 100] }, fill: { v: "#ff0000" } },
});
const controller = createLayer(comp, "null", { name: "Controller" });
const words = createLayer(comp, "text", { name: "Title", parentId: controller.id });
const matte = createLayer(comp, "shape", { name: "Window", props: { shape: "ellipse" } });
const cut = createLayer(comp, "shape", {
  name: "Cut",
  matte: { layerId: matte.id, mode: "alpha-inverted" },
});

function build(layers: Layer[]) {
  const done = commit(
    createDocument({ name: "L" }),
    [
      { type: "composition.add", params: { composition: comp } },
      { type: "layer.add", params: { compositionId: comp.id, layers } },
    ],
    { actor: "user" },
  );
  if (!done.ok) throw new Error(done.error.message);
  return done.doc;
}

type Json = Record<string, any>;

/** What any player relies on: every layer typed, numbered once and every animated value in order. */
function strict(file: Json) {
  for (const key of ["v", "fr", "ip", "op", "w", "h", "layers", "assets"]) {
    expect(file).toHaveProperty(key);
  }
  const check = (layers: Json[]) => {
    const numbers = layers.map((l) => l.ind);
    expect(new Set(numbers).size).toBe(numbers.length);
    for (const layer of layers) {
      expect([0, 1, 2, 3, 4]).toContain(layer.ty);
      expect(layer.op).toBeGreaterThan(layer.ip);
      if (layer.parent !== undefined) expect(numbers).toContain(layer.parent);
      for (const value of Object.values(layer.ks) as Json[]) {
        if (value.a !== 1) continue;
        const times = value.k.map((k: Json) => k.t);
        expect([...times].sort((a, b) => a - b)).toEqual(times);
        for (const k of value.k) expect(k.s.every(Number.isFinite)).toBe(true);
      }
    }
  };
  check(file.layers);
  for (const asset of file.assets) if (asset.layers) check(asset.layers);
}

describe("Lottie", () => {
  it("writes what players show and names what they cannot", async () => {
    const doc = build([box, star, controller, words, matte, cut]);
    const { json, lost } = await exportLottie({
      doc,
      compositionId: comp.id,
      assets: { image: async () => null },
    });
    const file = JSON.parse(json) as Json;
    strict(file);
    expect(file).toMatchObject({ fr: 30, ip: 0, op: 60, w: 400, h: 300 });
    // Top first, with the matte directly above what it cuts and the background last.
    expect(file.layers.map((l: Json) => l.nm)).toEqual([
      "Window",
      "Cut",
      "Title",
      "Controller",
      "Star",
      "Box",
      "Background",
    ]);
    expect(file.layers[0].td).toBe(1);
    expect(file.layers[1].tt).toBe(2);
    const moved = file.layers[5];
    expect(moved.ks.p.k).toEqual([
      { t: 0, s: [100, 100, 0], o: { x: [0.33], y: [0] }, i: { x: [0.67], y: [1] } },
      { t: 30, s: [300, 100, 0], o: { x: [0], y: [0] }, i: { x: [1], y: [1] } },
    ]);
    expect(moved.ks.r).toEqual({ a: 0, k: 45 });
    expect(moved.ks.o).toEqual({ a: 0, k: 50 });
    const [group] = file.layers[4].shapes;
    expect(group.it.map((i: Json) => i.ty)).toEqual(["sh", "fl", "tr"]);
    expect(group.it[0].ks.k.v).toHaveLength(10);
    expect(file.layers[4].bm).toBe(1);
    expect(lost).toEqual([expect.stringMatching(/^Text .*: Title$/)]);
    // Text still carries what follows it, as an empty layer.
    expect(file.layers[2]).toMatchObject({ ty: 3, parent: file.layers[3].ind });
  });
});

describe("WAV depths", () => {
  const sound: [Float32Array, Float32Array] = [
    new Float32Array([1, -1]),
    new Float32Array([0, 0.5]),
  ];

  it("writes 24-bit whole numbers and 32-bit floats with a matching header", () => {
    for (const [depth, kind] of [
      [24, 1],
      [32, 3],
    ] as const) {
      const header = new DataView(wavHeader(2, 96000, depth).buffer);
      expect([header.getUint16(20, true), header.getUint16(34, true)]).toEqual([kind, depth]);
      expect(header.getUint32(24, true)).toBe(96000);
      expect(header.getUint32(40, true)).toBe((2 * 2 * depth) / 8);
      expect(wavSamples(sound, depth)).toHaveLength((2 * 2 * depth) / 8);
    }
    expect([...wavSamples(sound, 24).subarray(0, 3)]).toEqual([0xff, 0xff, 0x7f]);
    const floats = new DataView(wavSamples(sound, 32).buffer);
    expect(floats.getFloat32(8, true)).toBe(-1);
  });
});
